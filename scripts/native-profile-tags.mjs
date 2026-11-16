import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/profile-tags-${Date.now()}`);
await mkdir(root, { recursive: true });
let child, browser, page;
const report = { status: "PENDING", checks: [], errors: [] };
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
try {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9368",
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9368/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9368");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await browser.contexts()[0].setOffline(true);
  const before = await invoke("load_catalogue");
  const person = before.portraits[0];
  const tagId = await invoke("save_tag", {
    input: {
      id: null,
      name: "Lunar Ritual",
      description: "",
      themeId: "lunar",
      overrides: {},
      pinned: false,
    },
  });
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  const card = () =>
    page.getByRole("option", { name: person.displayName, exact: true });
  const profile = () =>
    page.getByRole("dialog", { name: "Portrait profile", exact: true });
  const manage = () =>
    page.getByRole("dialog", { name: "Manage collections", exact: true });
  await card().click();
  await expect(profile()).toBeVisible();
  await profile()
    .getByRole("button", { name: "+ Add Tags", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await manage()
    .getByRole("checkbox", { name: "Lunar Ritual", exact: true })
    .check();
  await manage().getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    profile().getByRole("button", { name: "Open Lunar Ritual collection" }),
  ).toBeVisible();
  assert.deepEqual(
    (await invoke("load_catalogue")).portraits.find((p) => p.id === person.id)
      .tagIds,
    [tagId],
  );
  report.checks.push("Add from empty profile, apply, refresh and persist");
  await profile()
    .getByRole("button", { name: "+ Add Tags", exact: true })
    .click();
  await expect(
    manage().getByRole("checkbox", { name: "Lunar Ritual", exact: true }),
  ).toBeChecked();
  await manage()
    .getByRole("checkbox", { name: "Lunar Ritual", exact: true })
    .uncheck();
  await manage().getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    profile().getByRole("button", { name: "Open Lunar Ritual collection" }),
  ).toBeVisible();
  report.checks.push(
    "Existing selection preserved and Cancel returns unchanged profile",
  );
  await profile()
    .getByRole("button", { name: "+ Add Tags", exact: true })
    .click();
  await manage()
    .getByRole("textbox", { name: "Search collections" })
    .fill("Profile new tag");
  await manage()
    .getByRole("button", { name: "+ Create “Profile new tag”", exact: true })
    .click();
  await expect(
    manage().getByRole("checkbox", { name: "Profile new tag", exact: true }),
  ).toBeChecked();
  await manage().getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    profile().getByRole("button", { name: "Open Profile new tag collection" }),
  ).toBeVisible();
  await page.screenshot({ path: resolve("evidence/profile-tags-native.png") });
  report.checks.push("Create and assign new tag from profile");
  await profile()
    .getByRole("button", { name: "Open Lunar Ritual collection" })
    .click();
  await page.locator(".tag-world .portrait").first().press("Enter");
  await profile()
    .getByRole("button", { name: "+ Add Tags", exact: true })
    .click();
  await manage()
    .getByRole("checkbox", { name: "Lunar Ritual", exact: true })
    .uncheck();
  await manage().getByRole("button", { name: "Apply", exact: true }).click();
  await expect(profile()).toBeVisible();
  await expect(
    profile().getByRole("button", { name: "Open Lunar Ritual collection" }),
  ).toHaveCount(0);
  await expect(
    profile().getByRole("button", { name: "Open Profile new tag collection" }),
  ).toBeVisible();
  report.checks.push(
    "Remove current collection membership from themed profile and return safely",
  );
  await page.reload();
  await card().press("Enter");
  await expect(
    profile().getByRole("button", { name: "Open Profile new tag collection" }),
  ).toBeVisible();
  await profile()
    .getByRole("button", { name: "+ Add Tags", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(profile()).toBeVisible();
  const after = await invoke("load_catalogue");
  const stable = (rows) => rows.map(({ tagIds, updatedAt, ...row }) => row);
  assert.deepEqual(stable(after.portraits), stable(before.portraits));
  assert.deepEqual(
    after.portraits.filter((p) => p.id !== person.id),
    before.portraits.filter((p) => p.id !== person.id),
  );
  assert.deepEqual(after.sections, before.sections);
  report.checks.push(
    "Reload persistence, Escape returns profile, all other portraits unchanged",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.error = String(e.stack ?? e);
  if (page) {
    report.body = await page.locator("body").innerText();
    await page.screenshot({ path: "evidence/profile-tags-failure.png" });
  }
  process.exitCode = 1;
} finally {
  await writeFile(
    resolve("evidence/profile-tags-native.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  await browser?.close();
  if (child && !child.killed) child.kill();
}
