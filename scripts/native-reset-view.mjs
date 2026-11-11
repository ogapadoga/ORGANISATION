import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
const root = resolve(`test-data/reset-view-${Date.now()}`),
  port = 9397;
const report = { status: "PENDING", checks: [], root, errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const gallery = () => page.locator(".catalogue");
const geometry = () =>
  gallery().evaluate((el) => {
    const v = el.getBoundingClientRect(),
      p = el.querySelector(".catalogue-plane").getBoundingClientRect();
    return {
      left: p.left - v.left,
      top: p.top - v.top,
      right: el.clientWidth - (p.right - v.left),
      bottom: el.clientHeight - (p.bottom - v.top),
      framed: el.dataset.framed,
      scale: Number(el.dataset.zoomScale),
      x: el.scrollLeft - Number(el.dataset.panOriginX),
      y: el.scrollTop - Number(el.dataset.panOriginY),
      inner: [...el.querySelectorAll(".section-scroll")].map(
        (s) => s.scrollTop,
      ),
    };
  });
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function enlarge() {
  const visibleSize = Math.round((await geometry()).scale * 72);
  await expect
    .poll(async () =>
      Number((await invoke("load_catalogue")).settings.portrait_size),
    )
    .toBe(visibleSize);
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 240 },
  });
  await page.reload();
  await expect(gallery()).toHaveAttribute("data-zoom-scale", String(240 / 72));
}
async function pan() {
  const box = await gallery().boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.8);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3, {
    steps: 8,
  });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect
    .poll(async () => {
      const g = await geometry();
      return g.x > 50 && g.y > 50;
    })
    .toBe(true);
  assert.deepEqual((await geometry()).inner, [0, 0, 0]);
}
async function reset() {
  const zen = await page.locator(".app.zen-mode").count();
  await page
    .locator(zen ? ".zen-actions" : ".masthead")
    .getByRole("button", { name: "Reset view", exact: true })
    .click();
  await expect(async () => {
    const g = await geometry();
    assert.equal(g.framed, "true");
    assert.ok(
      Math.abs(g.left - g.right) < 1 && Math.abs(g.top - g.bottom) < 1,
      JSON.stringify(g),
    );
    assert.ok(
      Math.min(g.left, g.right, g.top, g.bottom) >= 31.5,
      JSON.stringify(g),
    );
    assert.deepEqual(g.inner, [0, 0, 0]);
  }).toPass({ timeout: 5000 });
  await expect(gallery()).not.toHaveClass(
    /is-pan-coasting|is-scrub-dragging|is-zoom-tool/,
  );
  return geometry();
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    if (ready) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await gallery().waitFor();
  const original = await invoke("load_catalogue");
  await check(
    "Ctrl-wheel supports the current below-100-percent zoom range without moving individual columns",
    async () => {
      const box = await gallery().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const before = (await geometry()).scale;
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, 4000);
      await page.keyboard.up("Control");
      await expect
        .poll(async () => (await geometry()).scale)
        .toBeLessThan(before);
      const g = await geometry();
      assert.ok(g.scale >= 1 / 72 && g.scale < 1);
      assert.deepEqual(g.inner, [0, 0, 0]);
    },
  );
  await check(
    "Space pans the shared field, and Reset centres the complete roster with even margins",
    async () => {
      await enlarge();
      await pan();
      await reset();
      await page.screenshot({ path: "evidence/reset-view-normal.png" });
    },
  );
  await check(
    "Focus and return to All use the shared camera while retaining hidden column scroll positions at zero",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await expect(page.getByRole("region")).toHaveCount(1);
      await enlarge();
      await pan();
      await reset();
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await expect(page.getByRole("region")).toHaveCount(3);
      await reset();
    },
  );
  await check(
    "Reset reframes after enlarged zoom and remains available in Zen, preserving records and order",
    async () => {
      await enlarge();
      await pan();
      const before = (await geometry()).scale;
      const fitted = await reset();
      assert.ok(fitted.scale < before);
      await page.getByRole("button", { name: "Enter Zen Mode" }).click();
      await expect(page.locator(".app")).toHaveClass(/zen-mode/);
      await reset();
      await page.screenshot({ path: "evidence/reset-view-zen.png" });
      const current = await invoke("load_catalogue");
      assert.deepEqual(current.portraits, original.portraits);
      assert.deepEqual(current.sections, original.sections);
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
  if (page && !page.isClosed())
    await page.screenshot({ path: "evidence/reset-view-failure.png" });
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const ended = new Promise((r) => child.once("exit", r));
    child.kill();
    await ended;
  }
  await writeFile(
    "evidence/reset-view-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
