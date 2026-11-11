import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/folder-linking-${Date.now()}`),
  port = 9349;
await mkdir(root, { recursive: true });
await mkdir("evidence", { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [], layouts: [] };
let child, browser, page, first, second, board, before;
const folderOne = join(root, "Linked folder Ω"),
  folderTwo = join(root, "New folder O'Neil 空间");
await mkdir(folderOne);
await mkdir(folderTwo);
await writeFile(join(folderOne, "keep.txt"), "User file stays untouched.");
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const row = async (id) => (await snapshot()).portraits.find((p) => p.id === id);
const folderToggle = () =>
  page.getByRole("button", { name: "Folder Linking Mode", exact: true });
const nameToggle = () =>
  page.getByRole("button", { name: "Name Editing Mode", exact: true });
const photoToggle = () =>
  page.getByRole("button", { name: "Photo Installation Mode", exact: true });
const target = (id) => page.locator(`[data-folder-id="${id}"]`);
const picker = (folderPath = null) =>
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-STA",
      "-File",
      resolve("scripts/folder-native-picker.ps1"),
      "-AppProcessId",
      String(child.pid),
      ...(folderPath ? ["-FolderPath", folderPath] : ["-Cancel"]),
    ],
    { windowsHide: true, timeout: 20000, encoding: "utf8" },
  ).trim();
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
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await folderToggle().waitFor({ timeout: 20000 });
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = null;
  if (child && child.exitCode === null && !child.killed) {
    const done = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await done;
  }
  child = null;
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (error) {
      if (error instanceof TypeError) return;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The isolated WebView debugger did not shut down.");
}
async function hover(id) {
  await page.mouse.move(3, 3);
  await target(id).hover();
  await expect(target(id)).toHaveAttribute("data-folder-highlight", "true");
  await expect(target(id)).toHaveCSS("outline-color", "rgb(84, 126, 104)");
}
async function choose(id, path) {
  await hover(id);
  await target(id).click();
  report.lastPicker = picker(path);
}
try {
  await start(true);
  before = await snapshot();
  [first, second] = before.portraits.filter((p) => p.sectionId === "blush");
  board = await invoke("save_board", {
    input: {
      id: null,
      sectionId: "boards",
      displayName: "Full board name",
      notes: "Keep board notes",
      linkedFolderPath: null,
    },
    displayTitle: "Brand Vision Board",
    thumbnailSource: null,
  });
  await page.reload();
  await folderToggle().waitFor();
  before = await snapshot();
  await check(
    "Third switch follows Photo and Name modes; only one mode can be active",
    async () => {
      const photo = await photoToggle().boundingBox(),
        name = await nameToggle().boundingBox(),
        folder = await folderToggle().boundingBox();
      assert.ok(name.y >= photo.y + photo.height);
      assert.ok(folder.y >= name.y + name.height);
      assert.ok(Math.abs(folder.x - name.x) < 1);
      await expect(folderToggle()).toHaveAttribute("aria-pressed", "false");
      await photoToggle().click();
      await folderToggle().click();
      await expect(photoToggle()).toHaveAttribute("aria-pressed", "false");
      await expect(folderToggle()).toHaveAttribute("aria-pressed", "true");
      await nameToggle().click();
      await expect(folderToggle()).toHaveAttribute("aria-pressed", "false");
      await folderToggle().click();
      await expect(nameToggle()).toHaveAttribute("aria-pressed", "false");
    },
  );
  await check(
    "Hover shows folder cue; native Windows picker cancellation changes nothing",
    async () => {
      await hover(first.id);
      await expect(target(first.id)).toHaveCSS("cursor", "pointer");
      await target(first.id).click();
      report.cancelPicker = picker();
      assert.equal((await row(first.id)).linkedFolderPath, null);
    },
  );
  await check(
    "Native folder picker links a Unicode folder without changing other portrait fields",
    async () => {
      await choose(first.id, folderOne);
      await expect
        .poll(async () => (await row(first.id)).linkedFolderPath)
        .toBe(folderOne);
      const current = await row(first.id),
        old = before.portraits.find((p) => p.id === first.id);
      assert.deepEqual(
        {
          ...current,
          linkedFolderPath: null,
          updatedAt: old.updatedAt,
          lastFolderStatus: old.lastFolderStatus,
        },
        old,
      );
      assert.equal((await row(second.id)).linkedFolderPath, null);
      assert.equal(
        await readFile(join(folderOne, "keep.txt"), "utf8"),
        "User file stays untouched.",
      );
    },
  );
  await check(
    "Clicking again relinks through the native picker and never opens the old folder",
    async () => {
      await choose(first.id, folderTwo);
      await expect
        .poll(async () => (await row(first.id)).linkedFolderPath)
        .toBe(folderTwo);
      assert.equal(
        await readFile(join(folderOne, "keep.txt"), "utf8"),
        "User file stays untouched.",
      );
    },
  );
  await check(
    "Stale and missing targets cannot overwrite a newer folder link",
    async () => {
      await assert.rejects(
        invoke("link_folder", {
          kind: "portrait",
          id: first.id,
          previous: folderOne,
          path: folderOne,
        }),
      );
      await assert.rejects(
        invoke("link_folder", {
          kind: "portrait",
          id: "removed",
          previous: null,
          path: folderOne,
        }),
      );
      assert.equal((await row(first.id)).linkedFolderPath, folderTwo);
    },
  );
  await check(
    "Board cover links a folder while its full name, title and notes remain intact",
    async () => {
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await expect(folderToggle()).toHaveAttribute("aria-pressed", "true");
      const item = target(board);
      await item.hover();
      await expect(item).toHaveAttribute("data-folder-highlight", "true");
      await item.click();
      report.boardPicker = picker(folderOne);
      await expect
        .poll(
          async () =>
            (await invoke("load_boards")).find((p) => p.id === board)
              ?.linkedFolderPath,
        )
        .toBe(folderOne);
      const current = (await invoke("load_boards")).find((p) => p.id === board);
      assert.equal(current.displayName, "Full board name");
      assert.equal(current.displayTitle, "Brand Vision Board");
      assert.equal(current.notes, "Keep board notes");
    },
  );
  await check(
    "All three switches fit above page tools at 1180, 1366 and 1920 widths",
    async () => {
      for (const pageName of ["boards", "portraits"]) {
        if (pageName === "portraits")
          await page.getByRole("button", { name: "Show portraits" }).click();
        for (const [width, height] of [
          [1180, 720],
          [1366, 768],
          [1920, 1080],
        ]) {
          await page.setViewportSize({ width, height });
          const photo = await photoToggle().boundingBox(),
            name = await nameToggle().boundingBox(),
            folder = await folderToggle().boundingBox(),
            tools = await page
              .locator(
                pageName === "boards"
                  ? ".boards-page .boards-tools"
                  : ".editorial-gallery .search",
              )
              .boundingBox();
          assert.ok(
            folder.y + folder.height + 6 <= tools.y,
            `${pageName} ${width}: switches overlap tools`,
          );
          report.layouts.push({
            pageName,
            width,
            height,
            photo,
            name,
            folder,
            tools,
          });
        }
      }
      await page.screenshot({ path: "evidence/folder-linking-active.png" });
    },
  );
  await check(
    "Escape exits; links persist after full restart with no user-file changes",
    async () => {
      await page.keyboard.press("Escape");
      await expect(folderToggle()).toHaveAttribute("aria-pressed", "false");
      await stop();
      await start();
      await expect(folderToggle()).toHaveAttribute("aria-pressed", "false");
      assert.equal((await row(first.id)).linkedFolderPath, folderTwo);
      assert.equal(
        (await invoke("load_boards")).find((p) => p.id === board)
          .linkedFolderPath,
        folderOne,
      );
      assert.equal(
        await readFile(join(folderOne, "keep.txt"), "utf8"),
        "User file stays untouched.",
      );
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.errors.push(String(error?.stack ?? error));
  console.error(error);
} finally {
  await stop();
  await writeFile(
    "evidence/folder-linking-native.json",
    JSON.stringify(report, null, 2),
  );
}
if (report.status !== "PASS") process.exitCode = 1;
