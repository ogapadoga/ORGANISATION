import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";

const root = resolve(`test-data/photo-installation-${Date.now()}`),
  port = 9347;
await mkdir(root, { recursive: true });
await mkdir("evidence", { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [], layouts: [] };
let child, browser, page, a, b, board, before, installedPath;
const photo = resolve("demo/portraits/001.jpg");
const sourceBytes = await readFile(photo);
const sentinel = join(root, "Linked folder Ω", "keep.txt");
await mkdir(join(root, "Linked folder Ω"));
await writeFile(sentinel, "User files stay untouched.");
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const toggle = () =>
  page.getByRole("button", { name: "Photo Installation Mode", exact: true });
const image = (id) => page.locator(`[data-photo-id="${id}"]`);
const copies = () => readdir(join(root, "thumbnails"));
const clipboard = (mode = "bitmap", text = "Portrait") =>
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-STA",
      "-File",
      resolve("scripts/crop-clipboard.ps1"),
      "-ImagePath",
      mode === "text" ? "" : photo,
      "-Mode",
      mode,
      "-Text",
      text,
    ],
    { windowsHide: true, timeout: 20000, encoding: "utf8" },
  );
const paste = () => page.keyboard.press("Control+v");
const row = async (id) => (await snapshot()).portraits.find((p) => p.id === id);
const cropRows = () => {
  const db = new DatabaseSync(join(root, "catalogue.sqlite3"), {
    readOnly: true,
  });
  try {
    return db
      .prepare("SELECT * FROM portrait_crops ORDER BY portrait_id")
      .all();
  } finally {
    db.close();
  }
};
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
async function saved(id, previous) {
  await expect
    .poll(async () => (await row(id)).thumbnailPath, { timeout: 30000 })
    .not.toBe(previous);
  await expect(page.locator("[data-photo-saving]")).toHaveCount(0, {
    timeout: 30000,
  });
  const path = (await row(id)).thumbnailPath;
  await expect(image(id).locator("img")).toHaveAttribute("src", /\.png$/);
  await expect
    .poll(() =>
      image(id)
        .locator("img")
        .evaluate((el) => el.complete && el.naturalWidth > 0),
    )
    .toBe(true);
  return path;
}
try {
  await start(true);
  before = await snapshot();
  [a, b] = before.portraits.filter((p) => p.sectionId === "blush");
  await invoke("save_portrait", {
    input: {
      id: a.id,
      sectionId: a.sectionId,
      displayName: a.displayName,
      notes: a.notes,
      linkedFolderPath: join(root, "Linked folder Ω"),
    },
    thumbnailSource: null,
  });
  board = await invoke("save_board", {
    input: {
      id: null,
      sectionId: "boards",
      displayName: "Installation Board",
      notes: "Keep my notes",
      linkedFolderPath: join(root, "Linked folder Ω"),
    },
    displayTitle: "Brand Vision Board",
    thumbnailSource: null,
  });
  await page.reload();
  await toggle().waitFor();
  before = await snapshot();
  await check(
    "Mode starts off and hovering/pasting does not import a photo",
    async () => {
      await expect(toggle()).toHaveAttribute("aria-pressed", "false");
      clipboard();
      await image(a.id).hover();
      await paste();
      assert.equal((await row(a.id)).thumbnailPath, null);
      assert.equal((await copies()).length, 0);
      await expect(page.locator("[data-photo-highlight]")).toHaveCount(0);
    },
  );
  await check(
    "Hover without selection installs a real Windows bitmap on the intended portrait",
    async () => {
      await toggle().click();
      await image(a.id).hover();
      await expect(image(a.id)).toHaveAttribute("data-photo-highlight", "true");
      await expect
        .poll(() =>
          image(a.id).evaluate((el) => getComputedStyle(el).outlineColor),
        )
        .toBe("rgb(145, 114, 59)");
      const style = await image(a.id).evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          outline: css.outlineWidth,
          colour: css.outlineColor,
          border: css.borderWidth,
        };
      });
      // WebView2 snaps CSS borders/outlines to physical pixels at Windows scaling.
      assert.ok(
        parseFloat(style.outline) >= 2 && parseFloat(style.outline) <= 3,
      );
      assert.ok(parseFloat(style.border) > 0 && parseFloat(style.border) <= 1);
      report.highlight = style;
      await expect(image(a.id).locator("..")).toHaveAttribute(
        "aria-selected",
        "false",
      );
      await paste();
      await image(b.id).hover();
      installedPath = await saved(a.id, null);
      assert.equal((await row(b.id)).thumbnailPath, null);
      const after = await snapshot();
      for (const p of after.portraits) {
        const old = before.portraits.find((x) => x.id === p.id);
        assert.deepEqual(
          {
            ...p,
            thumbnailPath: old.thumbnailPath,
            updatedAt: old.updatedAt,
            lastFolderStatus: old.lastFolderStatus,
          },
          old,
        );
      }
      const bytes = await readFile(installedPath);
      assert.equal(bytes.readUInt32BE(16), 620);
      assert.equal(bytes.readUInt32BE(20), 800);
      assert.equal(cropRows().length, 1);
      assert.equal(
        (await copies()).length,
        2,
        "only the thumbnail and retained source remain",
      );
    },
  );
  await check(
    "Registered PNG clipboard replaces only the target and cleans obsolete managed copies",
    async () => {
      const png = cropRows()[0].source_path;
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-STA",
          "-File",
          resolve("scripts/crop-clipboard.ps1"),
          "-ImagePath",
          png,
          "-Mode",
          "png",
        ],
        { windowsHide: true },
      );
      await image(a.id).hover();
      const old = installedPath;
      await paste();
      installedPath = await saved(a.id, old);
      assert.equal((await copies()).length, 2);
      await assert.rejects(readFile(old), /ENOENT/);
    },
  );
  await check(
    "Text clipboard reports an error and preserves the previous photo",
    async () => {
      clipboard("text");
      await image(a.id).hover();
      await paste();
      await expect(page.locator(".toast")).toContainText(
        "No usable clipboard image",
        { timeout: 15000 },
      );
      await expect(page.locator("[data-photo-saving]")).toHaveCount(0);
      assert.equal((await row(a.id)).thumbnailPath, installedPath);
      assert.equal((await copies()).length, 2);
    },
  );
  await check(
    "Search text paste and open dialogs never replace a hovered thumbnail",
    async () => {
      const search = page.getByRole("textbox", { name: "Search portraits" });
      await search.focus();
      await image(a.id).hover();
      await paste();
      await expect(search).toHaveValue("Portrait");
      await expect(page.locator("[data-photo-highlight]")).toHaveCount(0);
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      clipboard();
      await image(a.id).hover();
      await page
        .getByRole("button", { name: "Section actions for Blush" })
        .click();
      await page
        .getByRole("menuitem", { name: "Add Portrait", exact: true })
        .click();
      await paste();
      await expect(page.locator("[data-photo-highlight]")).toHaveCount(0);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal((await row(a.id)).thumbnailPath, installedPath);
      assert.equal((await copies()).length, 2);
    },
  );
  await check(
    "Scrolling virtual rows retargets the actual image under a stationary pointer",
    async () => {
      await image(a.id).hover();
      await page.getByLabel("Scroll Blush", { exact: true }).evaluate((el) => {
        el.scrollTop = 1200;
      });
      await expect
        .poll(() =>
          page.locator("[data-photo-highlight]").getAttribute("data-photo-id"),
        )
        .not.toBe(a.id);
      const target = await page
        .locator("[data-photo-highlight]")
        .getAttribute("data-photo-id");
      assert.ok(target);
      await paste();
      await saved(target, null);
      assert.equal((await row(a.id)).thumbnailPath, installedPath);
      await page.getByLabel("Scroll Blush", { exact: true }).evaluate((el) => {
        el.scrollTop = 0;
      });
      await image(a.id).waitFor();
    },
  );
  await check(
    "Focus mode and an empty thumbnail accept paste; original crops remain adjustable",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await image(b.id).hover();
      await paste();
      await saved(b.id, null);
      await page
        .getByRole("button", {
          name: `Actions for ${a.displayName}`,
          exact: true,
        })
        .click();
      await page
        .getByRole("menuitem", { name: "Adjust thumbnail", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Done", exact: true }),
      ).toBeEnabled({ timeout: 20000 });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(toggle()).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "ALL", exact: true }).click();
    },
  );
  await check(
    "Board covers install offline while keeping names, titles, notes and linked paths",
    async () => {
      const old = (await invoke("load_boards"))[0];
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await expect(toggle()).toHaveAttribute("aria-pressed", "true");
      await image(board).hover();
      await expect(image(board)).toHaveAttribute(
        "data-photo-highlight",
        "true",
      );
      await paste();
      await expect
        .poll(async () => (await invoke("load_boards"))[0].thumbnailPath, {
          timeout: 30000,
        })
        .not.toBeNull();
      await expect(page.locator("[data-photo-saving]")).toHaveCount(0);
      await expect(image(board).locator("img")).toHaveAttribute(
        "src",
        /\.png$/,
      );
      const current = (await invoke("load_boards"))[0];
      assert.deepEqual(
        {
          ...current,
          thumbnailPath: old.thumbnailPath,
          updatedAt: old.updatedAt,
          lastFolderStatus: old.lastFolderStatus,
        },
        old,
      );
      const box = await image(board).boundingBox();
      assert.ok(Math.abs(box.width / box.height - 2.9) < 0.03);
      const files = await copies();
      await assert.rejects(
        invoke("install_board_photo", { id: board, token: "expired" }),
        /expired/,
      );
      const draft = await invoke("crop_import", { kind: "file", path: photo });
      await assert.rejects(
        invoke("install_board_photo", { id: "deleted", token: draft.token }),
        /no longer exists/,
      );
      await invoke("crop_release", { token: draft.token });
      assert.deepEqual(await copies(), files);
    },
  );
  await check(
    "Header and mode controls fit at 1180, 1366 and 1920 pixels",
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
          const layout = await page.evaluate(() => {
            const app = [...document.querySelectorAll(".app")].find(
              (el) => !el.hidden,
            );
            const button = app
              .querySelector(".photo-install-toggle")
              .getBoundingClientRect();
            const title = app
              .querySelector(".title-column")
              .getBoundingClientRect();
            return {
              width: innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              button: { x: button.x, right: button.right },
              title: { x: title.x, right: title.right },
            };
          });
          assert.ok(layout.scrollWidth <= width);
          assert.ok(layout.button.x >= 0 && layout.button.right <= width);
          assert.ok(
            layout.button.right <= layout.title.x ||
              layout.button.x >= layout.title.right,
          );
          report.layouts.push({ pageName, ...layout });
        }
      }
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 1672,
        height: 940,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await image(a.id).hover();
      await page.screenshot({ path: "evidence/photo-installation-active.png" });
    },
  );
  await check(
    "Escape exits, existing images survive restart, and the mode restarts off",
    async () => {
      await page.keyboard.press("Escape");
      await expect(toggle()).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator("[data-photo-highlight]")).toHaveCount(0);
      const paths = (await snapshot()).portraits
        .filter((p) => p.thumbnailPath)
        .map((p) => [p.id, p.thumbnailPath]);
      const boardPath = (await invoke("load_boards"))[0].thumbnailPath;
      await toggle().click();
      await stop();
      await start();
      await expect(toggle()).toHaveAttribute("aria-pressed", "false");
      assert.deepEqual(
        (await snapshot()).portraits
          .filter((p) => p.thumbnailPath)
          .map((p) => [p.id, p.thumbnailPath]),
        paths,
      );
      assert.equal((await invoke("load_boards"))[0].thumbnailPath, boardPath);
      assert.deepEqual(await readFile(photo), sourceBytes);
      assert.equal(
        await readFile(sentinel, "utf8"),
        "User files stay untouched.",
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
    await page.screenshot({ path: "evidence/photo-installation-failure.png" });
} finally {
  await writeFile(
    "evidence/photo-installation-native.json",
    JSON.stringify(report, null, 2),
  );
  await stop();
}
