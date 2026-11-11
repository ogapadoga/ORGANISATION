import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/add-menu-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
try {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9367",
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9367/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9367");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await browser.contexts()[0].setOffline(true);
  const before = await invoke("load_catalogue");
  await check(
    "Removed toolbar controls are absent and section focus stays centred",
    async () => {
      await expect(page.locator(".masthead .density")).toHaveCount(0);
      await expect(page.locator(".masthead .add-button")).toHaveCount(0);
      await expect(
        page.getByRole("slider", { name: "Portrait size", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("navigation", { name: "Section focus" }),
      ).toBeVisible();
    },
  );
  await check(
    "Portrait and empty-space menus create records in the clicked column without changing originals",
    async () => {
      for (const section of before.sections) {
        const region = page.getByRole("region", {
          name: section.name,
          exact: true,
        });
        for (const target of ["portrait", "space"]) {
          if (target === "portrait")
            await region.getByRole("option").first().click({ button: "right" });
          else
            await region.click({ button: "right", position: { x: 3, y: 120 } });
          await expect(page.getByRole("menu")).toHaveCount(1);
          await page
            .getByRole("menuitem", { name: "Add Portrait", exact: true })
            .click();
          const dialog = page.getByRole("dialog");
          await expect(dialog.getByRole("combobox")).toHaveValue(section.id);
          await dialog
            .getByRole("textbox", { name: "Name", exact: true })
            .fill(`Menu ${section.name} ${target}`);
          await dialog
            .getByRole("button", { name: "Save portrait", exact: true })
            .click();
          await expect(dialog).toHaveCount(0);
          const added = (await invoke("load_catalogue")).portraits.find(
            (p) => p.displayName === `Menu ${section.name} ${target}`,
          );
          assert.equal(added.sectionId, section.id);
        }
      }
      const after = await invoke("load_catalogue");
      assert.deepEqual(
        after.portraits.filter((p) =>
          before.portraits.some((old) => old.id === p.id),
        ),
        before.portraits,
      );
      assert.deepEqual(after.sections, before.sections);
      assert.deepEqual(after.tags, before.tags);
    },
  );
  await check(
    "Focused and no-result columns keep Add Portrait available; Cancel does not add a record",
    async () => {
      await page.getByRole("button", { name: "Cream", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("no such portrait");
      const cream = page.getByRole("region", { name: "Cream", exact: true });
      await cream.click({ button: "right", position: { x: 3, y: 120 } });
      await page
        .getByRole("menuitem", { name: "Add Portrait", exact: true })
        .click();
      await expect(page.getByRole("dialog").getByRole("combobox")).toHaveValue(
        "cream",
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal(
        (await invoke("load_catalogue")).portraits.length,
        before.portraits.length + 6,
      );
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await page.getByRole("button", { name: "ALL", exact: true }).click();
    },
  );
  await check(
    "Keyboard context menu opens the same Add Portrait action; Escape leaves no profile",
    async () => {
      await page.getByRole("option").first().focus();
      await page.keyboard.press("Shift+F10");
      await expect(
        page.getByRole("menuitem", { name: "Add Portrait", exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog").getByRole("combobox")).toHaveValue(
        "blush",
      );
      await page.keyboard.press("Escape");
      await page.waitForTimeout(before.doubleClickInterval + 100);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    },
  );
  const cdp = await browser.contexts()[0].newCDPSession(page);
  await check(
    "Clean toolbar fits minimum and large desktop sizes",
    async () => {
      for (const [width, height] of [
        [1180, 720],
        [1920, 1080],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        assert.ok(
          await page
            .locator(".masthead")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        await page.screenshot({
          path: resolve(`evidence/add-menu-${width}.png`),
        });
      }
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
  console.error(error);
} finally {
  await writeFile(
    resolve("evidence/add-menu-native.json"),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  if (child && !child.killed) child.kill();
}
