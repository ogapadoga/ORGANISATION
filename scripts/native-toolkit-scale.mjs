import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/toolkit-scale-${Date.now()}`),
  port = 9440;
const report = {
  status: "PENDING",
  root,
  checks: [],
  errors: [],
  measurements: {},
  nativeOutput: "",
};
let process, browser, page;
const invoke = (cmd, args = {}) =>
  page.evaluate(
    ({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args),
    { cmd, args },
  );
try {
  await mkdir(root, { recursive: true });
  process = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...globalThis.process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "10000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  for (const stream of [process.stdout, process.stderr]) stream.on("data", (chunk) => { report.nativeOutput = (report.nativeOutput + chunk.toString()).slice(-12000); });
  process.on("exit", (code, signal) => { report.nativeExit = { code, signal }; });
  let ready = false;
  for (let i = 0; i < 160; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (ready) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("button", { name: "Catalogue tools", exact: true })
    .waitFor();
  const original = await invoke("load_catalogue");
  assert.equal(original.portraits.length, 10000);
  const cards = await page.locator(".catalogue .portrait").count();
  assert.ok(cards > 0 && cards < 600);
  report.measurements.mountedCards = cards;
  await page
    .getByRole("button", { name: "Select portraits", exact: true })
    .click();
  await page.locator(".catalogue").focus();
  await page.keyboard.press("Control+a");
  await expect(
    page.getByRole("button", { name: "Edit 10000 selected", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Edit 10000 selected", exact: true })
    .click();
  assert.ok((await page.locator(".tools-person-row").count()) <= 100);
  report.checks.push(
    "10,000 records remain virtualized; Select all covers the full catalogue and the bulk browser renders one page",
  );
  await page.getByLabel("Rename with a numbered prefix").check();
  await page.getByLabel("Prefix", { exact: true }).fill("Scale");
  await page
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("10000 portraits");
  await page.evaluate(() => {
    window.__scaleTicks = 0;
    window.__scaleTimer = setInterval(() => window.__scaleTicks++, 10);
  });
  const start = Date.now();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 60000 });
  const edited = await invoke("load_catalogue");
  report.measurements.bulkEditMs = Date.now() - start;
  assert.equal(edited.portraits.length, 10000);
  assert.ok(edited.portraits.every((p) => p.displayName.startsWith("Scale ")));
  const ticks = await page.evaluate(() => {
    clearInterval(window.__scaleTimer);
    return window.__scaleTicks;
  });
  assert.ok(ticks > 0);
  report.measurements.uiHeartbeatTicks = ticks;
  report.checks.push(
    "A reviewed 10,000-record rename commits atomically on a worker while the webview remains responsive",
  );
  const undoStart = Date.now();
  await page
    .locator(".workspace-header")
    .getByRole("button", { name: "Undo", exact: true })
    .click();
  await expect
    .poll(
      async () => (await invoke("load_catalogue")).portraits[0].displayName,
      { timeout: 60000 },
    )
    .toBe(original.portraits[0].displayName);
  const after = await invoke("load_catalogue");
  assert.deepEqual(after.portraits, original.portraits);
  report.measurements.undoMs = Date.now() - undoStart;
  report.checks.push(
    "One Undo restores the full 10,000-record batch exactly, including ordering and metadata",
  );
  await page.getByRole("button", { name: "← Portraits", exact: true }).click();
  const search = page.getByRole("textbox", {
    name: "Search portraits",
    exact: true,
  });
  const searchStart = Date.now();
  await search.fill("Portrait 9999");
  await expect(page.locator(".catalogue .portrait")).toHaveCount(1);
  report.measurements.searchMs = Date.now() - searchStart;
  assert.deepEqual(report.errors, []);
  report.checks.push(
    "Search across 10,000 records returns the matching virtualized portrait without page errors",
  );
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  globalThis.process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: "evidence/toolkit-scale-failure.png" }).catch((error) => { report.screenshotError = String(error); });
} finally {
  await browser?.close();
  if (process && process.exitCode === null) {
    const done = new Promise((r) => process.once("exit", r));
    process.kill();
    await done;
  }
  await writeFile(
    "evidence/toolkit-scale-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
