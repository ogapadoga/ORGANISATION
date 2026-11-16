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

const session = await verificationSession("page-polish");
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
  for (const [width, height] of [
    [1520, 940],
    [1180, 720],
  ]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      if (theme === "dark")
        await page.getByRole("switch", { name: "Dark mode" }).click();
      for (const name of [
        "Appearance",
        "Backups & recovery",
        "Feedback",
        "Boards",
        "Studio",
      ]) {
        await rail.getByRole("button", { name, exact: true }).click();
        await pause(400);
        if (name === "Appearance" || name === "Backups & recovery") {
          const selector =
            name === "Appearance" ? ".customise-panel" : ".backup-panel";
          assert.equal(
            await page
              .locator(selector)
              .evaluate((el) => getComputedStyle(el).overflowY),
            "visible",
          );
        }
        if (name === "Feedback")
          await expect(
            page.getByRole("region", { name: "Feedback note editor" }),
          ).toHaveCount(0);
        if (name === "Boards") {
          const mode = page.getByRole("group", { name: "Mode", exact: true });
          await expect(mode).toBeVisible();
          await mode.getByRole("button", { name: "Name Editing Mode" }).click();
          await expect(
            mode.getByRole("button", { name: "Name Editing Mode" }),
          ).toHaveAttribute("aria-pressed", "true");
          await mode
            .getByRole("button", { name: "Folder Linking Mode" })
            .click();
          await expect(
            mode.getByRole("button", { name: "Name Editing Mode" }),
          ).toHaveAttribute("aria-pressed", "false");
          await mode
            .getByRole("button", { name: "Folder Linking Mode" })
            .click();
        }
        if (name === "Studio") {
          for (const tab of [
            "Projects",
            "Smart Rooms",
            "Import inbox",
            "Spreadsheet",
            "Colour search",
            "Storage health",
          ]) {
            await page.getByRole("tab", { name: tab, exact: true }).click();
            await pause(300);
            await page.screenshot({
              path: join(
                session.output,
                `${theme}-${width}-studio-${tab.replaceAll(" ", "-")}.png`,
              ),
            });
          }
        }
        report.checks.push(`${theme} ${width} ${name}`);
      }
      if (theme === "dark")
        await page.getByRole("switch", { name: "Dark mode" }).click();
    }
  }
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
