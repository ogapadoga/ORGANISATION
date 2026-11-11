import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";

const root = resolve(`test-data/name-editing-${Date.now()}`),
  port = 9348;
await mkdir(root, { recursive: true });
await mkdir("evidence", { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [], layouts: [] };
let child, browser, page, a, b, board, before;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const row = async (id) => (await snapshot()).portraits.find((p) => p.id === id);
const toggle = () =>
  page.getByRole("button", { name: "Name Editing Mode", exact: true });
const photos = () =>
  page.getByRole("button", { name: "Photo Installation Mode", exact: true });
const label = (id) => page.locator(`[data-name-id="${id}"]`);
const input = () => page.locator("[data-name-input]");
async function check(name, run) {
  await run();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
async function start(seed = false) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await toggle().waitFor({ timeout: 20000 });
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = null;
  if (child && child.exitCode === null && !child.killed) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  child = null;
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("The isolated WebView debugger did not shut down.");
}
async function hover(id) {
  await page.mouse.move(3, 3);
  await label(id).hover();
  await expect(input()).toBeFocused();
  await expect(input()).toHaveCSS("color", "rgb(196, 34, 50)");
}
async function saved(id, name) {
  await expect
    .poll(async () => (await row(id)).displayName, { timeout: 20000 })
    .toBe(name);
  await expect(input()).toHaveCount(0);
  await expect(label(id)).toHaveText(name);
}
try {
  await start(true);
  before = await snapshot();
  [a, b] = before.portraits.filter((p) => p.sectionId === "blush");
  await mkdir(join(root, "Linked folder Ω"));
  await writeFile(join(root, "Linked folder Ω", "keep.txt"), "Keep user files");
  await invoke("save_portrait", {
    input: {
      id: a.id,
      sectionId: a.sectionId,
      displayName: a.displayName,
      notes: "Preserve my notes",
      linkedFolderPath: join(root, "Linked folder Ω"),
    },
    thumbnailSource: resolve("demo/portraits/001.jpg"),
  });
  board = await invoke("save_board", {
    input: {
      id: null,
      sectionId: "boards",
      displayName: "Full board record name",
      notes: "Preserve board notes",
      linkedFolderPath: null,
    },
    displayTitle: "Brand Vision Board",
    thumbnailSource: resolve("demo/portraits/002.jpg"),
  });
  await page.reload();
  await toggle().waitFor();
  before = await snapshot();
  await check(
    "Toggle is directly below Photo Installation Mode; modes start off and switch exclusively",
    async () => {
      await expect(toggle()).toHaveAttribute("aria-pressed", "false");
      await label(a.id).hover();
      await expect(input()).toHaveCount(0);
      const p = await photos().boundingBox(),
        n = await toggle().boundingBox();
      assert.ok(n.y >= p.y + p.height && n.y - p.y - p.height < 10);
      assert.ok(Math.abs(p.x - n.x) < 1 && Math.abs(p.width - n.width) < 1);
      await photos().click();
      await toggle().click();
      await expect(toggle()).toHaveAttribute("aria-pressed", "true");
      await expect(photos()).toHaveAttribute("aria-pressed", "false");
    },
  );
  await check(
    "Hover turns the name red, selects its text, and typing plus Enter saves without opening a folder",
    async () => {
      await hover(a.id);
      assert.deepEqual(
        await input().evaluate((el) => [el.selectionStart, el.selectionEnd]),
        [0, a.displayName.length],
      );
      await page.keyboard.type("Ava Bloom");
      await label(b.id).hover();
      await expect(input()).toHaveAttribute(
        "aria-label",
        `Edit name for ${a.displayName}`,
      );
      await page.keyboard.press("Enter");
      await saved(a.id, "Ava Bloom");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const now = await row(a.id),
        old = before.portraits.find((p) => p.id === a.id);
      assert.deepEqual(
        {
          ...now,
          displayName: old.displayName,
          updatedAt: old.updatedAt,
          lastFolderStatus: old.lastFolderStatus,
        },
        old,
      );
      assert.equal((await row(b.id)).displayName, b.displayName);
    },
  );
  await check(
    "Escape cancels and blank names are rejected without replacing the original",
    async () => {
      await hover(a.id);
      await page.keyboard.type("Do not save");
      await page.keyboard.press("Escape");
      await expect(input()).toHaveCount(0);
      assert.equal((await row(a.id)).displayName, "Ava Bloom");
      await hover(a.id);
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Enter");
      await expect(input()).toHaveAttribute("aria-invalid", "true");
      assert.equal((await row(a.id)).displayName, "Ava Bloom");
      await page.keyboard.press("Escape");
      await expect(toggle()).toHaveAttribute("aria-pressed", "true");
    },
  );
  await check(
    "Unicode input works; clicking elsewhere saves; search focus is never stolen",
    async () => {
      await hover(a.id);
      await page.keyboard.insertText("Amélie 林");
      const search = page.getByRole("textbox", { name: "Search portraits" });
      await search.click();
      await saved(a.id, "Amélie 林");
      await expect(search).toBeFocused();
      await label(b.id).hover();
      await expect(input()).toHaveCount(0);
      await expect(search).toBeFocused();
      await search.fill("Amélie");
      await expect(label(a.id)).toBeVisible();
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
    },
  );
  await check(
    "Virtual scrolling saves the edited record before its row unmounts",
    async () => {
      await hover(a.id);
      await page.keyboard.type("Saved after scrolling");
      await page.getByLabel("Scroll Blush", { exact: true }).evaluate((el) => {
        el.scrollTop = 5000;
      });
      await expect
        .poll(async () => (await row(a.id)).displayName, { timeout: 20000 })
        .toBe("Saved after scrolling");
      await page.getByLabel("Scroll Blush", { exact: true }).evaluate((el) => {
        el.scrollTop = 0;
      });
      await expect(label(a.id)).toHaveText("Saved after scrolling");
      assert.ok(
        (await page.locator(".portrait").count()) < 300,
        "the 1,000-record catalogue remains virtualized",
      );
    },
  );
  await check(
    "Native database write failure preserves the name and allows retry",
    async () => {
      await hover(a.id);
      await page.keyboard.type("Retry succeeds");
      const lock = new DatabaseSync(join(root, "catalogue.sqlite3"));
      lock.exec("BEGIN IMMEDIATE");
      try {
        await page.keyboard.press("Enter");
        await expect(input()).toHaveAttribute("aria-invalid", "true", {
          timeout: 15000,
        });
      } finally {
        lock.exec("ROLLBACK");
        lock.close();
      }
      assert.equal((await row(a.id)).displayName, "Saved after scrolling");
      await expect(input()).toHaveValue("Retry succeeds");
      await page.keyboard.press("Enter");
      await saved(a.id, "Retry succeeds");
    },
  );
  await check(
    "Focused categories retain inline editing; photo mode and dialogs keep their usual behavior",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await hover(b.id);
      await page.keyboard.type("Focus name");
      await page.keyboard.press("Enter");
      await saved(b.id, "Focus name");
      await photos().click();
      await expect(toggle()).toHaveAttribute("aria-pressed", "false");
      await page.locator(`[data-photo-id="${a.id}"]`).hover();
      await expect(page.locator("[data-photo-highlight]")).toHaveCount(1);
      await toggle().click();
      await expect(page.locator("[data-photo-highlight]")).toHaveCount(0);
      await page
        .getByRole("button", { name: "Section actions for Blush" })
        .click();
      await page
        .getByRole("menuitem", { name: "Add Portrait", exact: true })
        .click();
      await expect(input()).toHaveCount(0);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("button", { name: "ALL", exact: true }).click();
    },
  );
  await check(
    "Board display titles edit in place while their separate full name, notes and cover stay intact",
    async () => {
      const old = (await invoke("load_boards"))[0];
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await hover(board);
      await page.keyboard.type("Creative Studio Notes");
      await page.keyboard.press("Enter");
      await expect
        .poll(async () => (await invoke("load_boards"))[0].displayTitle)
        .toBe("Creative Studio Notes");
      await expect(input()).toHaveCount(0);
      const now = (await invoke("load_boards"))[0];
      assert.deepEqual(
        { ...now, displayTitle: old.displayTitle, updatedAt: old.updatedAt },
        old,
      );
    },
  );
  await check(
    "Both toggle rows fit above the tools at minimum, normal and large window sizes",
    async () => {
      const session = await browser.contexts()[0].newCDPSession(page);
      for (const pageName of ["boards", "portraits"]) {
        if (pageName === "portraits")
          await page
            .getByRole("button", { name: "‹ Portraits", exact: true })
            .click();
        for (const [width, height] of [
          [1180, 720],
          [1366, 768],
          [1920, 1080],
        ]) {
          await session.send("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await page.waitForTimeout(150);
          const p = await photos().boundingBox(),
            n = await toggle().boundingBox();
          const tools = await page
            .locator(
              pageName === "boards"
                ? ".boards-tools"
                : ".app:not([hidden]) .search",
            )
            .boundingBox();
          assert.ok(n.y + n.height + 2 <= tools.y);
          assert.ok(Math.abs(p.x - n.x) < 1);
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          report.layouts.push({
            pageName,
            width,
            height,
            photo: p,
            names: n,
            tools,
          });
        }
      }
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 1672,
        height: 940,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await hover(a.id);
      await page.screenshot({ path: "evidence/name-editing-active.png" });
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Renamed records survive full restart, modes start off, source image and linked files remain unchanged",
    async () => {
      const state = await snapshot(),
        boardState = await invoke("load_boards");
      await stop();
      await start();
      await expect(toggle()).toHaveAttribute("aria-pressed", "false");
      await expect(photos()).toHaveAttribute("aria-pressed", "false");
      assert.deepEqual((await snapshot()).portraits, state.portraits);
      assert.deepEqual(await invoke("load_boards"), boardState);
      assert.equal(
        await readFile(join(root, "Linked folder Ω", "keep.txt"), "utf8"),
        "Keep user files",
      );
      assert.equal(
        (await row(a.id)).thumbnailPath,
        before.portraits.find((p) => p.id === a.id).thumbnailPath,
      );
      assert.equal((await snapshot()).portraits.length, 1000);
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack || error);
  process.exitCode = 1;
  console.error(error);
  if (page)
    await page.screenshot({ path: "evidence/name-editing-failure.png" });
} finally {
  await writeFile(
    "evidence/name-editing-native.json",
    JSON.stringify(report, null, 2),
  );
  await stop();
}
