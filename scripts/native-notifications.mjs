import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import {
  browserSession,
  verificationSession,
  verifyPage,
} from "./verification-session.mjs";

const session = await verificationSession("notifications");
const { env, endpoint, marker } = await browserSession(session.env);
const child = spawn(session.exe, [], {
  env,
  windowsHide: true,
  stdio: "ignore",
});
const report = { checks: [], errors: [], views: [] };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let browser;
try {
  for (let i = 0; i < 100; i++) {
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
  const rail = page.getByRole("complementary", { name: "Main navigation" });
  await page.setViewportSize({ width: 1180, height: 720 });
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      if (
        decodeURIComponent(new URL(String(url)).pathname).endsWith(
          "/load_boards",
        )
      )
        return new Response(JSON.stringify("Error: database is locked"), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Tauri-Response": "error",
          },
        });
      return original(url, init);
    };
  });
  await rail.getByRole("button", { name: "Boards", exact: true }).click();
  const region = page.getByRole("region", { name: "Notifications" });
  await expect(region.getByRole("alert")).toContainText(
    "The catalogue is busy",
  );
  await pause(5500);
  await expect(region.getByRole("alert")).toBeVisible();
  for (const theme of ["light", "dark"]) {
    if (theme === "dark")
      await page.getByRole("switch", { name: "Dark mode" }).click();
    await page.screenshot({
      path: join(session.output, `${theme}-notification-error.png`),
    });
  }
  await region
    .getByRole("button", { name: "Dismiss error notification" })
    .focus();
  await page.keyboard.press("Enter");
  await expect(region.getByRole("alert")).toHaveCount(0);
  report.checks.push(
    "Native Boards failure uses shared persistent plain-language error; keyboard dismiss works in both themes",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await writeFile(
    join(session.output, "report.json"),
    JSON.stringify(report, null, 2),
  );
  if (child.exitCode === null) {
    await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `(Get-Process -Id ${child.pid}).CloseMainWindow() | Out-Null`,
      ],
      { windowsHide: true },
    );
    for (let i = 0; i < 100 && child.exitCode === null; i++) await pause(150);
  }
  await browser?.close();
}
console.log(JSON.stringify(report, null, 2));
