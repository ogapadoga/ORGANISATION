import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = JSON.parse(
  await readFile("evidence/native-10000.json", "utf8"),
).root;
const report = { checks: [], metrics: {} };
let child, browser, page;
async function start(release = false) {
  child = spawn(
    resolve(
      `src-tauri/target/${release ? "release" : "debug"}/organisation.exe`,
    ),
    [],
    {
      windowsHide: true,
      env: {
        ...process.env,
        ORGANISATION_DATA_DIR: root,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          '--remote-debugging-port=9337 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost"',
      },
      stdio: "ignore",
    },
  );
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9337/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9337");
  page = browser.contexts()[0].pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 20000 });
}
async function stop() {
  await browser?.close();
  if (child && child.exitCode === null && !child.killed) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  await new Promise((r) => setTimeout(r, 500));
}
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
try {
  await start();
  const id =
    (await invoke("load_catalogue")).portraits.find(
      (p) => p.displayName === "Disconnected test drive",
    )?.id ??
    (await invoke("save_portrait", {
      input: {
        id: null,
        displayName: "Disconnected test drive",
        sectionId: "blush",
        linkedFolderPath: "Z:\\Disconnected drive\\Portraits",
        notes: "",
      },
      thumbnailSource: null,
    }));
  await stop();
  await start();
  await check(
    "Launch with disconnected path retains it and unrelated portraits remain usable",
    async () => {
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("Disconnected test drive");
      await expect(page.getByText("Folder unavailable")).toBeVisible();
      const p = (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === id,
      );
      assert.equal(p.linkedFolderPath, "Z:\\Disconnected drive\\Portraits");
      await page.getByRole("button", { name: "Clear search" }).click();
      await expect
        .poll(() => page.getByRole("option").count())
        .toBeGreaterThan(10);
      await invoke("delete_portrait", { id });
    },
  );
  await check("10000-record native scrolling frame measurement", async () => {
    await page.reload();
    await page.locator(".section-scroll").first().waitFor();
    report.metrics = await page.evaluate(async () => {
      const pane = document.querySelector(".section-scroll");
      const frames = [];
      let before = performance.now();
      for (let i = 0; i < 60; i++) {
        pane.scrollTop += 180;
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        frames.push(now - before);
        before = now;
      }
      frames.sort((a, b) => a - b);
      return {
        frames: frames.length,
        medianMs: frames[30],
        p95Ms: frames[57],
        mountedCards: document.querySelectorAll(".portrait").length,
        scrollTop: pane.scrollTop,
      };
    });
    assert.ok(report.metrics.mountedCards < 150);
    assert.ok(report.metrics.scrollTop > 5000);
  });
  await check(
    "Compact and large densities fit the minimum viewport",
    async () => {
      await page.setViewportSize({ width: 1180, height: 720 });
      for (const size of [72, 160]) {
        await invoke("save_settings", {
          sections: [],
          values: { portrait_size: size },
        });
        await page.reload();
        await expect(
          page.getByRole("slider", { name: "Portrait size" }),
        ).toHaveValue(String(size));
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        );
        await page.screenshot({
          path: resolve(`evidence/density-${size}.png`),
        });
      }
    },
  );
  await stop();
  await start(true);
  await check(
    "Optimized release executable launches offline with production data isolation",
    async () => {
      const data = await invoke("load_catalogue");
      assert.equal(data.sections.length, 3);
      assert.equal(data.portraits.length, 0);
      await browser.contexts()[0].setOffline(true);
      await page.reload();
      await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .waitFor();
      assert.equal(await page.getByRole("region").count(), 3);
      await page.screenshot({ path: resolve("evidence/release-empty.png") });
    },
  );
} catch (e) {
  report.error = String(e.stack ?? e);
  console.error(e);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile("evidence/native-edge.json", JSON.stringify(report, null, 2));
}
