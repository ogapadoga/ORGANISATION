import { nativeInteractionSession } from "./native-interaction-session.mjs";
import { verifyPage } from "./verification-session.mjs";
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const {
  root,
  port,
  executable,
  env: browserEnv,
  marker,
} = await nativeInteractionSession("zen-mode");
const report = {
  status: "PENDING",
  root,
  executable,
  checks: [],
  errors: [],
};
let child;
let browser;

async function dimensions(page) {
  return page.evaluate(() => ({
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
  }));
}

try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...browserEnv,
      ORGANISATION_V3_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        browserEnv.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS,
    },
  });
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      if (ready) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready, "The native app did not start in time");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Enter Zen Mode" }).waitFor();
  await page.getByRole("button", { name: "Powder", exact: true }).click();
  await expect(
    page.getByRole("region").and(page.locator(".section")),
  ).toHaveCount(1);
  const before = await dimensions(page);
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  await expect(
    page.getByRole("button", { name: "Exit Zen Mode" }),
  ).toBeVisible();
  const visibility = await page.evaluate(() => ({
    sidebar: getComputedStyle(document.querySelector(".archive-rail")).display,
    header: getComputedStyle(document.querySelector(".masthead")).display,
    footer: getComputedStyle(document.querySelector(".footer")).display,
  }));
  assert.deepEqual(visibility, {
    sidebar: "none",
    header: "none",
    footer: "none",
  });
  const fullscreen = await dimensions(page);
  assert.ok(fullscreen.outerWidth >= before.outerWidth);
  assert.ok(fullscreen.outerHeight >= before.outerHeight);
  await expect(page.getByRole("region", { name: "Powder" })).toBeVisible();
  await page.screenshot({ path: "evidence/zen-mode-native.png" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".editorial-gallery")).not.toHaveClass(/zen-mode/);
  await expect(page.getByRole("region", { name: "Powder" })).toBeVisible();
  await page.keyboard.press("F11");
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  await page.keyboard.press("F11");
  await expect(page.locator(".editorial-gallery")).not.toHaveClass(/zen-mode/);
  report.before = before;
  report.fullscreen = fullscreen;
  report.visibility = visibility;
  report.checks.push(
    "native fullscreen",
    "photo-only layout",
    "focused category preserved",
    "Escape exit",
    "F11 toggle",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child?.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/zen-mode-native.json",
    JSON.stringify(report, null, 2),
  );
}

console.log(JSON.stringify(report, null, 2));
