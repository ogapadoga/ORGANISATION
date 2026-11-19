// Screenshots every main screen of a V3 release build in a disposable test-data profile.
// Usage: node scripts/ui-capture.mjs src-tauri/target/release/organisation-v3.exe
// Output: evidence/stabilization/ui-capture-*/ (light + dark, 1520x940 and 1180x720).
import { chromium } from "@playwright/test";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import {
  browserSession,
  verificationSession,
  verifyPage,
} from "./verification-session.mjs";

const run = promisify(execFile);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const session = await verificationSession("ui-capture");
const { env, endpoint, marker } = await browserSession(session.env);
const child = spawn(session.exe, [], {
  windowsHide: true,
  stdio: "ignore",
  env,
});
const report = { executable: session.exe, screenshots: [], errors: [] };
let browser;
try {
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null)
      throw Error("Native startup exited " + child.exitCode);
    try {
      if ((await fetch(endpoint + "/json/version")).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await pause(200);
  }
  browser = await chromium.connectOverCDP(endpoint);
  const page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page
    .getByRole("complementary", { name: "Main navigation" })
    .waitFor({ timeout: 20000 });
  await pause(1500);
  const rail = page.getByRole("complementary", { name: "Main navigation" });
  const shot = async (name) => {
    await pause(500);
    const file = join(session.output, name + ".png");
    await page.screenshot({ path: file });
    report.screenshots.push(file);
  };
  const closeOverlay = async () => {
    await page.keyboard.press("Escape");
    await pause(300);
    const back = page.getByRole("button", { name: /^Back to portraits$/ });
    if (await back.isVisible().catch(() => false)) await back.click();
    await pause(300);
  };
  const pages = async (prefix) => {
    const labels = await rail
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons
          .map((button) => button.getAttribute("aria-label") || "")
          .filter(
            (label) =>
              label &&
              !/^(Quick search|Dark mode|Collapse sidebar|Expand sidebar|Catalogue settings)$/.test(
                label,
              ),
          ),
      );
    for (const [index, label] of labels.entries()) {
      await rail.getByRole("button", { name: label, exact: true }).click();
      await pause(900);
      await shot(
        `${prefix}-${String(index + 1).padStart(2, "0")}-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
      );
      await closeOverlay();
    }
    await rail.getByRole("button", { name: "Catalogue", exact: true }).click();
    await pause(600);
  };
  for (const [width, height] of [
    [1520, 940],
    [1180, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await pages(`light-${width}`);
    await page.getByRole("switch", { name: "Dark mode" }).click();
    await pause(900);
    await pages(`dark-${width}`);
    await page.getByRole("switch", { name: "Dark mode" }).click();
    await pause(600);
  }
} finally {
  await writeFile(
    join(session.output, "ui-capture.json"),
    JSON.stringify(report, null, 2),
  );
  if (child.exitCode === null) {
    await run("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `(Get-Process -Id ${child.pid}).CloseMainWindow() | Out-Null`,
    ]);
    for (let i = 0; i < 100 && child.exitCode === null; i++) await pause(150);
  }
  await browser?.close();
}
console.log(
  `${report.screenshots.length} screenshots, ${report.errors.length} page errors`,
);
console.log("Output: " + session.output);
if (report.errors.length) process.exitCode = 1;
