import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, realpath } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/profile-paste-${Date.now()}`);
let port = 9640;
const report = { status: "PENDING", root, checks: [], errors: [], layouts: [] };
let child, browser, page;
const source = resolve("demo/portraits/001.jpg");
const originalSource = await readFile(source);
const folder = join(root, "Linked folder O'Neil 空间");
const sentinel = join(folder, "preserve.txt");
await mkdir(folder, { recursive: true });
await mkdir("evidence", { recursive: true });
await writeFile(sentinel, "Original linked file");
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const row = async (id) => (await snapshot()).portraits.find((p) => p.id === id);
const profile = () =>
  page.getByRole("dialog", { name: "Portrait profile", exact: true });
const photo = () =>
  profile().getByRole("region", { name: "Profile photo", exact: true });
const card = (id) => page.locator(`[data-portrait-id="${id}"]`);
const clipboard = (mode = "bitmap", path = source, text = "Tag search text") =>
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-STA",
      "-File",
      resolve("scripts/crop-clipboard.ps1"),
      "-Mode",
      mode,
      "-ImagePath",
      mode === "text" ? "" : path,
      "-Text",
      text,
    ],
    { windowsHide: true, timeout: 20000, encoding: "utf8" },
  );
async function launch(seed = false) {
  port += 1;
  const env = { ...process.env };
  delete env.ORGANISATION_SEED;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, `webview-${Date.now()}`),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) {
        ready = true;
        break;
      }
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready, "Isolated Windows WebView did not start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  page = context.pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await context.setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  child = undefined;
}
async function openProfile(id) {
  await card(id).scrollIntoViewIfNeeded();
  await card(id).focus();
  await page.keyboard.press("Enter");
  await expect(profile()).toBeVisible();
}
async function closeProfile() {
  await profile()
    .getByRole("button", { name: "Close profile", exact: true })
    .click();
  await expect(profile()).toHaveCount(0);
}
async function saved(id, previous) {
  await expect
    .poll(async () => (await row(id)).thumbnailPath, { timeout: 30000 })
    .not.toBe(previous);
  await expect(
    profile().getByText("Photo saved.", { exact: true }),
  ).toBeVisible();
  await expect(photo()).toHaveAttribute("aria-busy", "false");
  await expect
    .poll(() =>
      photo()
        .locator("img")
        .evaluate((image) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  const path = (await row(id)).thumbnailPath;
  assert.equal(
    await realpath(dirname(path)),
    await realpath(join(root, "thumbnails")),
  );
  assert.equal(
    await photo().locator("img").getAttribute("src"),
    await card(id).locator(".portrait-photo img").getAttribute("src"),
  );
  return path;
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}

try {
  await launch(true);
  const initial = await snapshot();
  const a = initial.portraits[0],
    b = initial.portraits[1];
  await invoke("save_portrait", {
    input: { ...a, notes: "Keep profile notes", linkedFolderPath: folder },
    thumbnailSource: source,
  });
  const tagId = await invoke("save_tag", {
    input: {
      id: null,
      name: "Profile paste collection",
      themeId: "lunar",
      description: "Keep this tag",
      overrides: {},
      pinned: false,
    },
  });
  await invoke("assign_tags", {
    portraitIds: [a.id],
    tagIds: [tagId],
    mode: "add",
  });
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await expect
    .poll(async () => (await row(a.id)).lastFolderStatus)
    .toBe("available");
  const before = await snapshot();
  let aPath, bPath;
  await check(
    "Ctrl+V in the open profile reads a real Windows bitmap, refreshes profile/gallery, and keeps the same profile open",
    async () => {
      await openProfile(a.id);
      await profile()
        .getByRole("button", { name: "Close dialog", exact: true })
        .focus();
      clipboard();
      await page.keyboard.press("Control+v");
      aPath = await saved(
        a.id,
        (await row(a.id)).thumbnailPath === a.thumbnailPath
          ? a.thumbnailPath
          : before.portraits.find((p) => p.id === a.id).thumbnailPath,
      );
      await expect(
        profile().getByRole("heading", { name: a.displayName, exact: true }),
      ).toBeVisible();
      await expect(profile().locator(".profile-tag-list button")).toHaveCount(
        1,
      );
      await closeProfile();
    },
  );
  await check(
    "Paste photo installs a registered PNG clipboard image into an empty profile without Photo Installation Mode",
    async () => {
      await openProfile(b.id);
      await expect(photo().getByText("No photo yet")).toBeVisible();
      clipboard("png", aPath);
      await profile()
        .getByRole("button", { name: "Paste photo", exact: true })
        .click();
      bPath = await saved(b.id, b.thumbnailPath);
      const dimensions = await photo()
        .locator("img")
        .evaluate((image) => [image.naturalWidth, image.naturalHeight]);
      assert.deepEqual(dimensions, [620, 800]);
    },
  );
  await check(
    "Text-only clipboard reports a recoverable error without changing the photo; a later image paste retries successfully",
    async () => {
      clipboard("text");
      await photo().click();
      await page.keyboard.press("Control+v");
      await expect(profile().getByRole("alert")).toContainText(
        "Photo not changed",
      );
      assert.equal((await row(b.id)).thumbnailPath, bPath);
      await expect(
        profile().getByRole("button", { name: "Paste photo", exact: true }),
      ).toBeEnabled();
      clipboard();
      await page.keyboard.press("Control+v");
      bPath = await saved(b.id, bPath);
      await expect(profile().getByRole("alert")).toHaveCount(0);
      await closeProfile();
    },
  );
  await check(
    "Tag-search text paste remains native; returning restores profile pasting and preserves membership",
    async () => {
      await openProfile(a.id);
      await profile()
        .getByRole("button", { name: "+ Add Tags", exact: true })
        .click();
      const manage = page.getByRole("dialog", {
        name: "Manage collections",
        exact: true,
      });
      clipboard("text", "", "Native text paste");
      await manage.getByRole("textbox", { name: "Search collections" }).focus();
      await page.keyboard.press("Control+v");
      await expect(
        manage.getByRole("textbox", { name: "Search collections" }),
      ).toHaveValue("Native text paste");
      await manage
        .getByRole("button", { name: "Close dialog", exact: true })
        .click();
      await expect(profile()).toBeVisible();
      assert.equal((await row(a.id)).thumbnailPath, aPath);
      clipboard();
      await page.keyboard.press("Control+v");
      aPath = await saved(a.id, aPath);
    },
  );
  await check(
    "Paste controls and photo remain accessible at 1180x720, 1440x900 and 1920x1080",
    async () => {
      const cdp = await page.context().newCDPSession(page);
      for (const [width, height] of [
        [1180, 720],
        [1440, 900],
        [1920, 1080],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await profile()
          .getByRole("button", { name: "Paste photo", exact: true })
          .scrollIntoViewIfNeeded();
        await expect(
          profile().getByRole("button", { name: "Paste photo", exact: true }),
        ).toBeInViewport();
        report.layouts.push(
          await profile().evaluate((dialog) => ({
            viewport: [innerWidth, innerHeight],
            width: dialog.clientWidth,
            horizontalOverflow: dialog.scrollWidth > dialog.clientWidth + 1,
          })),
        );
        assert.equal(report.layouts.at(-1).horizontalOverflow, false);
      }
      await page.screenshot({ path: "evidence/profile-paste-native.png" });
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await closeProfile();
    },
  );
  await check(
    "Both pasted photos survive full restart; all 1000 portrait names, tags, notes, folder links and user source/sentinel files are preserved",
    async () => {
      const withoutPhotoChanges = (p) => {
        const { thumbnailPath, updatedAt, ...rest } = p;
        return rest;
      };
      const final = await snapshot();
      assert.equal(final.portraits.length, 1000);
      assert.deepEqual(
        final.portraits.map(withoutPhotoChanges),
        before.portraits.map(withoutPhotoChanges),
      );
      assert.deepEqual(final.sections, before.sections);
      for (const p of final.portraits.filter(
        (p) => p.id !== a.id && p.id !== b.id,
      ))
        assert.deepEqual(
          p,
          before.portraits.find((old) => old.id === p.id),
        );
      await stop();
      await launch();
      assert.deepEqual((await snapshot()).portraits, final.portraits);
      await openProfile(a.id);
      await expect(photo().locator("img")).toBeVisible();
      assert.equal((await row(a.id)).thumbnailPath, aPath);
      assert.equal((await row(b.id)).thumbnailPath, bPath);
      assert.deepEqual(await readFile(source), originalSource);
      assert.equal(await readFile(sentinel, "utf8"), "Original linked file");
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  await page
    ?.screenshot({ path: "evidence/profile-paste-failure.png" })
    .catch(() => {});
} finally {
  await stop();
  await writeFile(
    "evidence/profile-paste-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
