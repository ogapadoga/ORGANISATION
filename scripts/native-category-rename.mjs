import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(`test-data/category-rename-${Date.now()}`);
const port = 9398;
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
async function start(seed = false) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, `webview-profile-${Date.now()}`),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      if (ready) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready, "Native app did not start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Reset view" }).waitFor();
}
async function stop() {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await new Promise((done) => setTimeout(done, 1000));
}
const snapshot = () =>
  page.evaluate(() => window.__TAURI_INTERNALS__.invoke("load_catalogue"));
async function rename(name) {
  await page
    .getByRole("button", { name, exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename category" }).click();
  return page.getByRole("dialog", { name: "Rename category" });
}
try {
  await mkdir(root, { recursive: true });
  await start(true);
  const before = await snapshot();
  const dialog = await rename("Blush");
  const input = dialog.getByRole("textbox", { name: "Category name" });
  await expect(input).toBeFocused();
  assert.deepEqual(
    await input.evaluate((el) => [el.selectionStart, el.selectionEnd]),
    [0, 5],
  );
  await input.fill("   ");
  await input.press("Enter");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await input.fill("People & Talent 人物");
  await input.press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "People & Talent 人物", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "People & Talent 人物" }),
  ).toBeVisible();
  const after = await snapshot();
  assert.deepEqual(after.portraits, before.portraits);
  assert.deepEqual(
    after.sections.map(({ name, updatedAt, ...rest }) => rest),
    before.sections.map(({ name, updatedAt, ...rest }) => rest),
  );
  report.checks.push(
    "Right-click menu, selected input, blank validation, Unicode rename and synchronized heading; portraits preserved",
  );
  const cancelled = await rename("Powder");
  await cancelled.getByRole("textbox").fill("Discarded");
  await cancelled.getByRole("textbox").press("Escape");
  await expect(cancelled).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Powder", exact: true }),
  ).toBeVisible();
  report.checks.push("Escape cancels without saving");
  await page
    .getByRole("button", { name: "People & Talent 人物", exact: true })
    .click();
  await page
    .getByRole("button", { name: "People & Talent 人物", exact: true })
    .focus();
  await page.keyboard.press("Shift+F10");
  await expect(
    page.getByRole("menuitem", { name: "Rename category" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "evidence/category-rename.png" });
  await stop();
  await start();
  await expect(
    page.getByRole("button", { name: "People & Talent 人物", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const restarted = await snapshot();
  assert.deepEqual(restarted.portraits, before.portraits);
  assert.equal(
    restarted.sections.find((section) => section.id === "blush").name,
    "People & Talent 人物",
  );
  report.checks.push(
    "Keyboard context menu, focus selection and rename persist after restart",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error?.stack ?? error);
  if (page && !page.isClosed())
    report.body = await page.locator("body").innerText();
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/category-rename-native.json",
    JSON.stringify(report, null, 2),
  );
  process.stdout.write(JSON.stringify(report, null, 2));
}
