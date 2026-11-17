import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { writeFile, copyFile } from "node:fs/promises";
import {
  browserSession,
  verificationSession,
  verifyPage,
} from "./verification-session.mjs";

const session = await verificationSession("portrait-fonts");
const { env, endpoint, marker } = await browserSession(session.env);
let child = spawn(session.exe, [], {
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
  let page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  let rail = page.getByRole("complementary", { name: "Main navigation" });
  await page.setViewportSize({ width: 1180, height: 720 });
  const invoke = (command, args = {}) =>
    page.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  const nav = (name) => rail.getByRole("button", { name, exact: true });
  const fontInput = page.getByLabel("Upload portrait name font");
  const ttf = join(session.base, "Acceptance.ttf");
  await copyFile("C:/Windows/Fonts/arial.ttf", ttf);
  const otf = join(session.base, "Acceptance.otf");
  await copyFile("src/assets/fonts/TenezTest-Regular.otf", otf);
  for (const path of [ttf, otf]) {
    await nav("Appearance").click();
    await fontInput.setInputFiles(path);
    await expect
      .poll(
        async () =>
          (await invoke("load_catalogue")).settings.portrait_name_font?.name,
      )
      .toBe(path.endsWith(".ttf") ? "Acceptance.ttf" : "Acceptance.otf");
    const spacing = await page
      .locator(".portrait-font-control .button-row")
      .evaluate((el) => {
        const [upload, reset] = [...el.querySelectorAll("button")].map(
          (button) => button.getBoundingClientRect(),
        );
        return {
          gap: reset.left - upload.right,
          wrappedGap: reset.top - upload.bottom,
        };
      });
    assert.ok(
      spacing.gap >= 7.9 || spacing.wrappedGap >= 7.9,
      "Font actions have a token gap, including when wrapped",
    );
    await page.screenshot({
      path: join(
        session.output,
        path.endsWith(".ttf") ? "ttf-appearance.png" : "otf-appearance.png",
      ),
    });
    await nav("Catalogue").click();
    await expect
      .poll(() =>
        page
          .locator(".portrait-name")
          .first()
          .evaluate((el) => getComputedStyle(el).fontFamily),
      )
      .toContain("PortraitCustom");
    await expect
      .poll(() =>
        page.evaluate(() => document.fonts.check('12px "PortraitCustom"')),
      )
      .toBe(true);
    await page.screenshot({
      path: join(session.output, path.endsWith(".ttf") ? "ttf.png" : "otf.png"),
    });
  }
  await page.locator(".portrait").first().focus();
  await page.keyboard.press("Enter");
  const profile = page.getByRole("dialog", { name: "Portrait profile" });
  await expect
    .poll(() =>
      profile
        .locator(".profile-name")
        .evaluate((el) => getComputedStyle(el).fontFamily),
    )
    .toContain("PortraitCustom");
  await profile
    .getByRole("button", { name: "Review photo", exact: true })
    .click();
  const review = page.getByRole("dialog", { name: "Portrait review" });
  await expect
    .poll(() =>
      review
        .locator(".review-details h3")
        .evaluate((el) => getComputedStyle(el).fontFamily),
    )
    .toContain("PortraitCustom");
  await page.keyboard.press("Escape");
  if (await profile.isVisible()) await page.keyboard.press("Escape");
  const backup = await invoke("create_backup");
  await nav("Appearance").click();
  await fontInput.setInputFiles({
    name: "broken.ttf",
    mimeType: "font/ttf",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("alert")).toContainText("valid TTF or OTF");
  assert.equal(
    (await invoke("load_catalogue")).settings.portrait_name_font.name,
    "Acceptance.otf",
  );
  await page.getByRole("button", { name: "Use default font" }).click();
  await expect
    .poll(
      async () => (await invoke("load_catalogue")).settings.portrait_name_font,
    )
    .toBe(null);
  await invoke("restore_backup", { path: backup.path, mode: "replace" });
  await page.reload();
  await page.getByRole("heading", { name: "Portrait catalogue." }).waitFor();
  await expect
    .poll(() =>
      page
        .locator(".portrait-name")
        .first()
        .evaluate((el) => getComputedStyle(el).fontFamily),
    )
    .toContain("PortraitCustom");
  assert.equal(
    (await invoke("load_catalogue")).settings.portrait_name_font.name,
    "Acceptance.otf",
  );
  await promisify(execFile)(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `(Get-Process -Id ${child.pid}).CloseMainWindow() | Out-Null`,
    ],
    { windowsHide: true },
  );
  for (let i = 0; i < 100 && child.exitCode === null; i++) await pause(150);
  assert.equal(child.exitCode, 0);
  await browser.close();
  child = spawn(session.exe, [], { env, windowsHide: true, stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(endpoint + "/json/version")).ok) break;
    } catch {
      /* WebView starts asynchronously. */
    }
    await pause(200);
  }
  browser = await chromium.connectOverCDP(endpoint);
  page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  rail = page.getByRole("complementary", { name: "Main navigation" });
  await page.setViewportSize({ width: 1180, height: 720 });
  await expect
    .poll(() =>
      page
        .locator(".portrait-name")
        .first()
        .evaluate((el) => getComputedStyle(el).fontFamily),
    )
    .toContain("PortraitCustom");
  await expect
    .poll(() =>
      page.evaluate(() => document.fonts.check('12px "PortraitCustom"')),
    )
    .toBe(true);
  await page.getByRole("switch", { name: "Dark mode" }).click();
  await nav("Appearance").click();
  await page.screenshot({ path: join(session.output, "dark-appearance.png") });
  report.checks.push(
    "TTF/OTF upload and rendering, invalid-file preservation, reset, backup/replace restore and normal close/reopen, dark appearance",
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
