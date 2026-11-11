import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const [label, exeArg] = process.argv.slice(2);
assert.match(label, /^(before|after)$/);
const exe = resolve(exeArg);
const identity = JSON.parse(
  execFileSync(exe, ["--build-identity"], {
    encoding: "utf8",
    windowsHide: true,
  }),
);
assert.equal(identity.profile, "release");
const out = join(root, "evidence/image-viewer/screen-previews-2026-11-06");
const base = join(
  root,
  "test-data/screen-previews-2026-11-06",
  label,
  String(Date.now()),
);
const master = join(root, "test-data/progressive-previews-2026-11-06/master");
const photo = (index) => "Photo " + String(index).padStart(2, "0") + ".jpg";
async function fixture(name, indexes) {
  const folder = join(base, name);
  await mkdir(folder, { recursive: true });
  await Promise.all(
    indexes.map((index, i) =>
      copyFile(join(master, photo(index)), join(folder, photo(i + 1))),
    ),
  );
  return folder;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = { label, identity, fixtureRoot: base, grid: [], fullscreen: [] };
const cdp = "http://127.0.0.1:9590";
const listening = () =>
  fetch(cdp + "/json/version").then(
    (r) => r.ok,
    () => false,
  );
async function session(folder, run) {
  assert.equal(await listening(), false);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(ORGANISATION_|WEBVIEW2_)/i.test(key),
    ),
  );
  const child = spawn(exe, ["--image-viewer", folder], {
    windowsHide: true,
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9590",
    },
  });
  let browser;
  try {
    for (let i = 0; i < 200 && !(await listening()); i++) {
      assert.equal(child.exitCode, null);
      await pause(100);
    }
    browser = await chromium.connectOverCDP(cdp);
    const page = browser.contexts()[0].pages()[0];
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.waitForFunction(
      (folder) =>
        document.querySelector('[aria-label="Folder address"]')?.value ===
        folder,
      folder,
    );
    await page.bringToFront();
    const viewport = await page.evaluate(() => ({
      screen: [screen.width, screen.height],
      devicePixelRatio,
    }));
    const measureMemory = async (action) => {
      const sampler = spawn(
        "python",
        [join(root, ".tools/measure-viewer-memory.py"), String(child.pid)],
        { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] },
      );
      const lines = createInterface({ input: sampler.stdout })[
        Symbol.asyncIterator
      ]();
      const exited = once(sampler, "exit");
      let metrics;
      try {
        assert.equal((await lines.next()).value, "ready");
        metrics = await action();
        await pause(150);
      } finally {
        sampler.stdin.end("\n");
      }
      const memory = JSON.parse((await lines.next()).value);
      assert.equal((await exited)[0], 0);
      assert.ok(memory.peak.processes >= 2);
      return { ...metrics, memory, viewport };
    };
    const value = await run(page, measureMemory);
    assert.deepEqual(errors, []);
    return value;
  } finally {
    if (child.exitCode === null) {
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$p=Get-CimInstance Win32_Process -Filter 'ProcessId=" +
            child.pid +
            "'; if ($p.ExecutablePath -ine '" +
            exe +
            "' -or $p.ParentProcessId -ne " +
            process.pid +
            ") {throw 'Unexpected process'}; if (-not (Get-Process -Id " +
            child.pid +
            ").CloseMainWindow()) {throw 'Close refused'}",
        ],
        { windowsHide: true },
      );
      for (let i = 0; i < 100 && child.exitCode === null; i++) await pause(100);
      assert.equal(child.exitCode, 0);
    }
    if (browser) await browser.close();
  }
}
const ready = await fixture("ready", []);
for (let index = 0; index < 3; index++) {
  const grid = await fixture(
    "grid-" + index,
    [1, 8, 9, 16, 17, 24, 25, 32, 33, 40, 41, 48],
  );
  const timing = await session(ready, (page, measure) =>
    measure(() =>
      page.evaluate(async (folder) => {
        const input = document.querySelector('[aria-label="Folder address"]');
        const set = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set;
        set.call(input, folder);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const start = performance.now();
        input.form.requestSubmit();
        let first = null;
        return new Promise((resolve, reject) => {
          function frame() {
            const elapsed = performance.now() - start;
            const count = [
              ...document.querySelectorAll(".iv-thumb img"),
            ].filter((img) => img.complete && img.naturalWidth > 0).length;
            if (count && first === null) first = elapsed;
            if (count === 12)
              resolve({
                firstMs: Math.round(first),
                allMs: Math.round(elapsed),
              });
            else if (elapsed > 30000)
              reject(Error("Grid timed out with " + count + " images"));
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        });
      }, grid),
    ),
  );
  result.grid.push(timing);
  console.log("grid", timing);
}
for (let index = 0; index < 3; index++) {
  const cinema = await fixture("cinema-" + index, [8, 16, 24, 32, 40, 48]);
  const timing = await session(cinema, async (page, measure) => {
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".iv-thumb img")].filter(
          (img) => img.complete && img.naturalWidth > 0,
        ).length === 6,
    );
    await pause(500);
    const measured = await measure(async () => {
      const transitions = [];
      for (let i = 1; i <= 6; i++) {
        const name = photo(i);
        const timing = await page.evaluate(
          async ({ name, first }) => {
            const control = first
              ? document.querySelector('button[aria-label="' + name + '"]')
              : document.querySelector('button[aria-label="Next image"]');
            if (!control) throw Error("Missing action for " + name);
            const start = performance.now();
            if (first)
              control.dispatchEvent(
                new MouseEvent("dblclick", { bubbles: true }),
              );
            else control.click();
            return new Promise((resolve, reject) => {
              function frame() {
                const elapsed = performance.now() - start;
                const img = document.querySelector(".iv-stage img");
                if (img?.alt === name && img.complete && img.naturalWidth > 0)
                  resolve({
                    ms: Math.round(elapsed),
                    width: img.naturalWidth,
                    height: img.naturalHeight,
                  });
                else if (elapsed > 15000)
                  reject(Error("Fullscreen timed out for " + name));
                else requestAnimationFrame(frame);
              }
              requestAnimationFrame(frame);
            });
          },
          { name, first: i === 1 },
        );
        transitions.push(timing);
        await pause(260);
      }
      return { transitions };
    });
    const { transitions } = measured;
    if (label === "after") {
      assert.ok(
        transitions.every(
          (photo) => photo.width <= 2560 && photo.height <= 1600,
        ),
      );
      await page.keyboard.press("+");
      await page.waitForFunction(
        () => document.querySelector(".iv-stage img")?.naturalWidth === 6000,
      );
      await page.getByRole("button", { name: "Fit", exact: true }).click();
      await page.waitForFunction(
        () => document.querySelector(".iv-stage img")?.naturalWidth === 2400,
      );
      return {
        ...measured,
        zoomCheck: "Original 6000 px on zoom, screen preview 2400 px on Fit",
      };
    }
    assert.ok(
      transitions.every(
        (photo) => photo.width === 6000 && photo.height === 4000,
      ),
    );
    return measured;
  });
  result.fullscreen.push(timing);
  console.log("fullscreen", timing);
}
await writeFile(join(out, label + ".json"), JSON.stringify(result, null, 2));
