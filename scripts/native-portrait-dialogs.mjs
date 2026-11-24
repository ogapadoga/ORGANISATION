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

const session = await verificationSession("portrait-dialogs");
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
  const shot = async (name) => {
    await pause(300);
    await page.screenshot({ path: join(session.output, name + ".png") });
  };
  for (const [width, height] of [
    [1520, 940],
    [1180, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("heading", { name: "Portrait catalogue." }).waitFor();
    for (const theme of ["light", "dark"]) {
      if (theme === "dark")
        await page.getByRole("switch", { name: "Dark mode" }).click();
      const prefix = `${theme}-${width}`;
      await page.locator(".portrait").first().focus();
      await page.keyboard.press("Enter");
      const profile = page.getByRole("dialog", { name: "Portrait profile" });
      await profile.waitFor();
      await shot(prefix + "-profile");
      await expect(
        profile.getByRole("button", { name: "Review photo", exact: true }),
      ).toHaveCount(0);
      const rating = profile.getByRole("combobox", { name: "Portrait rating" });
      const pick = profile.getByRole("button", { name: "Pick", exact: true });
      await rating.selectOption("4");
      await expect(rating).toHaveValue("4");
      await pick.click();
      await expect(pick).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await page.locator(".portrait").first().focus();
      await page.keyboard.press("Enter");
      await expect(rating).toHaveValue("4");
      await expect(pick).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: /^Section actions for / })
        .first()
        .click();
      await page.getByRole("button", { name: /^More section actions/ }).click();
      await page
        .getByRole("menuitem", { name: "Add Portrait", exact: true })
        .click();
      const editor = page.getByRole("dialog", { name: "Add portrait" });
      await expect(
        editor.getByRole("textbox", { name: "Name", exact: true }),
      ).toBeFocused();
      await shot(prefix + "-add-portrait");
      await expect(
        editor.getByRole("button", { name: "Add photo…", exact: true }),
      ).toBeVisible();
      const sizing = await editor.evaluate((el) => ({
        scroll: el.scrollHeight,
        client: el.clientHeight,
      }));
      assert.ok(sizing.scroll <= sizing.client + 1, JSON.stringify(sizing));
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", {
        name: "Quick search and commands",
      });
      await palette.waitFor();
      await shot(prefix + "-palette");
      const paletteSize = await palette.evaluate((el) => ({
        scroll: el.scrollHeight,
        client: el.clientHeight,
      }));
      assert.ok(
        paletteSize.scroll <= paletteSize.client + 1,
        JSON.stringify(paletteSize),
      );
      const input = palette.getByRole("combobox");
      await expect(input).toBeFocused();
      const first = await input.getAttribute("aria-activedescendant");
      await input.press("ArrowDown");
      assert.notEqual(await input.getAttribute("aria-activedescendant"), first);
      await expect(input).toBeFocused();
      await input.fill("reset");
      await expect(palette.getByRole("option").first()).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await input.fill("Amelia");
      await expect(
        palette.getByRole("group", { name: "Portraits" }),
      ).toBeVisible();
      await expect(
        palette.getByRole("option").first().locator("img"),
      ).toBeVisible();
      await shot(prefix + "-palette-portraits");
      await page.keyboard.press("Escape");
    }
    await page.getByRole("switch", { name: "Dark mode" }).click();
  }
  report.checks.push(
    "Profile ratings and decisions persist; Review photo is absent; Name focus and form fit; palette grouping, thumbnails and keyboard focus",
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
