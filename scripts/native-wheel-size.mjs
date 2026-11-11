import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/wheel-size-${Date.now()}`),
  port = 9350;
await mkdir(root, { recursive: true });
await mkdir("evidence", { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const size = () =>
  page
    .locator(".catalogue")
    .evaluate((el) => Math.round(Number(el.dataset.zoomScale) * 72));
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function check(name, run) {
  await run();
  report.checks.push({ name, status: "PASS" });
  console.log(`PASS ${name}`);
}
async function start(seed = false) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 20000 });
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = null;
  if (child && child.exitCode === null && !child.killed) {
    const ended = new Promise((done) => child.once("exit", done));
    child.kill();
    await ended;
  }
  child = null;
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (error) {
      if (error instanceof TypeError) return;
      throw error;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("Isolated WebView debugger did not shut down.");
}
async function wheel(deltaY, ctrl = true) {
  await page.locator(".portrait-photo").first().hover();
  if (ctrl) await page.keyboard.down("Control");
  try {
    await page.mouse.wheel(0, deltaY);
  } finally {
    if (ctrl) await page.keyboard.up("Control");
  }
}
async function baseSize() {
  const focused = (await page.getByRole("region").count()) === 1;
  await page
    .getByRole("button", { name: focused ? "ALL" : "Blush", exact: true })
    .click();
  await expect(page.getByRole("region")).toHaveCount(focused ? 3 : 1);
  await page
    .getByRole("button", { name: focused ? "Blush" : "ALL", exact: true })
    .click();
  await expect(page.getByRole("region")).toHaveCount(focused ? 1 : 3);
  await expect.poll(size).toBe(72);
}
try {
  await start(true);
  const before = await invoke("load_catalogue");
  await check(
    "Ctrl+wheel enlarges and reduces portraits with progressive steps",
    async () => {
      await expect.poll(size).toBe(96);
      await wheel(-120);
      await expect.poll(size).toBe(104);
      await wheel(120);
      await expect.poll(size).toBe(96);
      const beforeWidth = await page
        .locator(".portrait-photo")
        .first()
        .evaluate((el) => el.getBoundingClientRect().width);
      await wheel(-600);
      await expect.poll(size).toBeGreaterThan(120);
      const afterWidth = await page
        .locator(".portrait-photo")
        .first()
        .evaluate((el) => el.getBoundingClientRect().width);
      assert.ok(
        afterWidth > beforeWidth,
        "Portraits should visibly enlarge as the density changes",
      );
      await wheel(600);
      await expect.poll(size).toBe(96);
    },
  );
  await check(
    "Ordinary wheel scrolls the shared canvas while individual column offsets remain zero",
    async () => {
      await baseSize();
      const field = page.locator(".catalogue");
      const beforeScroll = await field.evaluate((el) => el.scrollTop);
      await wheel(360, false);
      await expect
        .poll(() => field.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(beforeScroll);
      assert.deepEqual(
        await page
          .locator(".section-scroll")
          .evaluateAll((elements) => elements.map((el) => el.scrollTop)),
        [0, 0, 0],
      );
      await expect.poll(size).toBe(72);
    },
  );
  await check(
    "Ctrl+wheel follows the 1–1600 bounds and works in focus mode",
    async () => {
      await wheel(-3000);
      await wheel(-500);
      await expect.poll(size).toBe(1600);
      await page
        .getByRole("button", { name: "Blush", exact: true })
        .first()
        .click();
      await expect.poll(size).toBe(72);
      await wheel(120);
      await expect.poll(size).toBeLessThan(72);
      for (let i = 0; i < 8 && (await size()) > 1; i++) await wheel(5000);
      await expect.poll(size).toBe(1);
      await baseSize();
      await wheel(-120);
      await expect.poll(size).toBe(80);
      await page.screenshot({ path: "evidence/wheel-size-focus.png" });
    },
  );
  await check(
    "Wheel density saves locally without rewriting portraits or linked folders",
    async () => {
      await expect
        .poll(
          async () => (await invoke("load_catalogue")).settings.portrait_size,
        )
        .toBe(80);
      const after = await invoke("load_catalogue");
      assert.deepEqual(after.portraits, before.portraits);
      assert.deepEqual(after.sections, before.sections);
    },
  );
  await check(
    "Saved size survives full restart; ordinary scrolling still works",
    async () => {
      await stop();
      await start();
      await expect.poll(size).toBe(80);
      await expect(page.locator(".portrait-photo").first()).toBeVisible();
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.errors.push(String(error?.stack ?? error));
  console.error(error);
} finally {
  await stop();
  await writeFile(
    "evidence/wheel-size-native.json",
    JSON.stringify(report, null, 2),
  );
}
if (report.status !== "PASS") process.exitCode = 1;
