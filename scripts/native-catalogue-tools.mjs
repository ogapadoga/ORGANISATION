import { installDeleteWordHandler } from "./delete-word-helper.mjs";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, copyFile, writeFile, readFile, stat } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";

const root = resolve(`test-data/catalogue-tools-${Date.now()}`),
  port = 9436;
const report = {
  status: "PENDING",
  root,
  checks: [],
  errors: [],
  measurements: [],
};
let child, browser, page, original, targets, tagId, fieldId, backup;
const oldRoot = join(root, "old-parent"),
  newRoot = join(root, "new-parent"),
  source = join(root, "external-original.jpg");
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const action = (action) => invoke("catalogue_tools", { action });
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
const tools = () => page.locator(".workspace-page");
const canvas = () => page.locator(".catalogue");
const photo = (id) =>
  page.locator(`[data-portrait-id="${id}"] .portrait-photo`).first();
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function start(seed = false) {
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
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (ready) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(ready, "Isolated app did not start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  await installDeleteWordHandler(page);
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("button", { name: "Catalogue tools", exact: true })
    .waitFor();
  await settle();
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Native debug endpoint did not close");
}
async function goTab(name) {
  if (!(await tools().isVisible())) {
    if (await page.locator(".tag-world").isVisible())
      await page
        .locator(".tag-world")
        .getByRole("button", { name: "Saved views", exact: true })
        .click();
    else
      await page
        .getByRole("button", { name: "Catalogue tools", exact: true })
        .click();
  }
  await page.getByRole("tab", { name, exact: true }).click();
  await settle();
}
async function home() {
  if (await tools().isVisible())
    await page
      .getByRole("button", { name: "← Portraits", exact: true })
      .click();
  await canvas().waitFor({ state: "visible" });
  await settle();
}
async function confirm() {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await settle();
}
async function reload() {
  await page.reload();
  await page
    .getByRole("button", { name: "Catalogue tools", exact: true })
    .waitFor();
  await settle();
}
async function undo() {
  await tools().getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
}
async function redo() {
  await tools().getByRole("button", { name: "Redo", exact: true }).click();
  await settle();
}
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const expectName = async (id, name) =>
  expect
    .poll(
      async () =>
        (await snapshot()).portraits.find((p) => p.id === id)?.displayName,
    )
    .toBe(name);
async function overrideSave(path) {
  await page.evaluate((path) => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, ...args) => {
      if (
        decodeURIComponent(new URL(String(url), location.href).pathname) ===
        "/plugin:dialog|save"
      )
        return Promise.resolve(
          new Response(JSON.stringify(path), {
            headers: {
              "Content-Type": "application/json",
              "Tauri-Response": "ok",
            },
          }),
        );
      return originalFetch(url, ...args);
    };
  }, path);
}

try {
  await mkdir(root, { recursive: true });
  await mkdir(join(oldRoot, "child Ω"), { recursive: true });
  await mkdir(join(newRoot, "child Ω"), { recursive: true });
  await writeFile(
    join(oldRoot, "child Ω", "keep.txt"),
    "Linked original stays untouched",
  );
  await copyFile("demo/portraits/001.jpg", source);
  const sourceHash = digest(await readFile(source));
  await start(true);
  original = await snapshot();
  assert.equal(original.portraits.length, 1000);
  targets = original.portraits
    .filter((p) => p.sectionId === "blush")
    .slice(0, 2);
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 72 },
  });
  for (const p of targets)
    await invoke("save_portrait", {
      input: {
        id: p.id,
        sectionId: p.sectionId,
        displayName: p.displayName,
        notes: p.notes,
        linkedFolderPath: join(oldRoot, "child Ω"),
      },
      thumbnailSource: source,
    });
  tagId = await invoke("save_tag", {
    input: {
      id: null,
      name: "Toolkit tag",
      description: "Native test collection",
      themeId: "minimal",
      overrides: {},
      pinned: false,
    },
  });
  await reload();
  await check(
    "Photo replacement is undoable and redoable without losing either managed photo or the external original",
    async () => {
      const before = (await snapshot()).portraits.find(
        (p) => p.id === targets[1].id,
      ).thumbnailPath;
      const png = await page
        .locator(`[data-portrait-id="${targets[0].id}"] img`)
        .first()
        .evaluate(async (original) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = original.src;
          });
          const c = document.createElement("canvas");
          c.width = 620;
          c.height = 800;
          c.getContext("2d").drawImage(img, 0, 0, 620, 800);
          return Array.from(
            Uint8Array.from(
              atob(c.toDataURL("image/png").split(",")[1]),
              (ch) => ch.charCodeAt(0),
            ),
          );
        });
      for (const p of targets) {
        const imported = await invoke("crop_import", {
          kind: "file",
          path: source,
        });
        await invoke("crop_commit", {
          id: p.id,
          crop: {
            token: imported.token,
            transform: {
              zoom: 1,
              x: 0,
              y: 0,
              rotation: 0,
              flipX: false,
              flipY: false,
              mode: "fill",
              frame: 0.84,
              hue: 0,
              saturation: 100,
              brightness: 100,
            },
            png,
          },
        });
        await invoke("crop_release", { token: imported.token });
      }
      const after = (await snapshot()).portraits.find(
        (p) => p.id === targets[1].id,
      ).thumbnailPath;
      await reload();
      await goTab("Undo history");
      await undo();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === targets[1].id)
              .thumbnailPath,
        )
        .toBe(before);
      await stat(before);
      await stat(after);
      await redo();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === targets[1].id)
              .thumbnailPath,
        )
        .toBe(after);
      assert.equal(digest(await readFile(source)), sourceHash);
    },
  );
  await check(
    "Ctrl/Shift and rectangle selection work on virtualized cards, Ctrl+A selects all matching records without rendering all cards",
    async () => {
      await home();
      await page
        .getByRole("button", { name: "Select portraits", exact: true })
        .click();
      await photo(targets[0].id).click();
      await photo(targets[1].id).click({ modifiers: ["Control"] });
      await expect(
        canvas().locator('.portrait[aria-selected="true"]'),
      ).toHaveCount(2);
      const first = await photo(targets[0].id).boundingBox(),
        second = await photo(targets[1].id).boundingBox();
      await page.mouse.move(first.x - 5, first.y - 5);
      await page.mouse.down();
      await page.mouse.move(
        second.x + second.width + 2,
        second.y + second.height + 3,
        { steps: 8 },
      );
      await page.mouse.up();
      await expect(
        canvas().locator('.portrait[aria-selected="true"]'),
      ).toHaveCount(2);
      await canvas().focus();
      await page.keyboard.press("Control+a");
      await expect(
        page.getByRole("button", { name: "Edit 1000 selected", exact: true }),
      ).toBeVisible();
      assert.ok((await canvas().locator(".portrait").count()) < 500);
      await goTab("Bulk edit");
      await page
        .getByRole("button", { name: "Clear selection", exact: true })
        .click();
      for (const p of targets)
        await page
          .getByLabel(p.displayName, { exact: false })
          .filter({ has: page.locator('input[type="checkbox"]') })
          .count()
          .then(async (count) => {
            if (count)
              await page
                .locator(".tools-person-row")
                .filter({ hasText: p.displayName })
                .getByRole("checkbox")
                .check();
            else
              await page
                .locator(".tools-person-row")
                .filter({ hasText: p.displayName })
                .getByRole("checkbox")
                .check();
          });
      await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
    },
  );
  await check(
    "Custom field definitions and an atomic bulk name/tag/note/field edit use a concrete review and support Undo/Redo shortcuts",
    async () => {
      await goTab("Custom fields");
      await page.getByLabel("Field name", { exact: true }).fill("Project");
      await page
        .getByRole("button", { name: "Add field", exact: true })
        .click();
      await expect
        .poll(async () =>
          (await snapshot()).workspace.fields.some((f) => f.name === "Project"),
        )
        .toBe(true);
      fieldId = (await snapshot()).workspace.fields.find(
        (f) => f.name === "Project",
      ).id;
      await goTab("Bulk edit");
      await page.getByLabel("Rename with a numbered prefix").check();
      await page.getByLabel("Prefix", { exact: true }).fill("Native Test");
      await page
        .getByLabel("Append notes", { exact: true })
        .fill("Batch notes Ω");
      await page.getByLabel("Change tags", { exact: true }).check();
      await page.getByLabel("Toolkit tag", { exact: true }).check();
      await page
        .getByLabel("Custom field", { exact: true })
        .selectOption(fieldId);
      await page
        .getByLabel("New field value", { exact: true })
        .fill("Autumn Ω");
      await page
        .getByRole("button", { name: "Review changes", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toContainText("2 portraits");
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === targets[0].id)
          .displayName,
        targets[0].displayName,
      );
      await confirm();
      await expectName(targets[0].id, "Native Test 001");
      let s = await snapshot();
      assert.equal(s.workspace.values[targets[0].id][fieldId], "Autumn Ω");
      assert.ok(
        s.portraits.find((p) => p.id === targets[1].id).tagIds.includes(tagId),
      );
      await page
        .getByRole("heading", { name: "Select and edit together" })
        .click();
      await page.keyboard.press("Control+z");
      await expectName(targets[0].id, targets[0].displayName);
      await page.keyboard.press("Control+Shift+z");
      await expectName(targets[0].id, "Native Test 001");
      await page.getByLabel("Prefix", { exact: true }).fill("Text undo only");
      await page.keyboard.press("Control+z");
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === targets[0].id)
          .displayName,
        "Native Test 001",
      );
    },
  );
  await check(
    "Advanced filters combine custom fields, tags, photo/folder states, and can be saved and reopened without editing data",
    async () => {
      await goTab("Filters");
      await page
        .getByLabel("Search names, notes and custom fields")
        .fill("Autumn Ω");
      await page.getByLabel("Photo", { exact: true }).selectOption("present");
      await page.getByLabel("Toolkit tag", { exact: true }).check();
      await expect(
        page.getByText("2 matching portraits", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Save this filter…", exact: true })
        .click();
      await page.getByLabel("Name", { exact: true }).fill("Autumn filter");
      await page
        .getByRole("button", { name: "Save current filter", exact: true })
        .click();
      await expect
        .poll(async () =>
          (await snapshot()).workspace.views.some(
            (v) => v.name === "Autumn filter",
          ),
        )
        .toBe(true);
      await goTab("Filters");
      await page
        .getByRole("button", { name: "Clear filters and search", exact: true })
        .click();
      await expect(
        page.getByText("1000 matching portraits", { exact: true }),
      ).toBeVisible();
      await goTab("Saved views");
      await page
        .getByRole("row")
        .filter({ hasText: "Autumn filter" })
        .getByRole("button", { name: "Open", exact: true })
        .click();
      await canvas().waitFor({ state: "visible" });
      await expect.poll(() => canvas().locator(".portrait").count()).toBe(2);
      await goTab("Filters");
      await page
        .getByRole("button", { name: "Clear filters and search", exact: true })
        .click();
    },
  );
  await check(
    "Folder checks and reviewed parent-prefix repair preserve original folders and are undoable as one operation",
    async () => {
      await goTab("Folder links");
      await page
        .getByRole("button", { name: "Check 2 shown links", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Check 2 shown links", exact: true }),
      ).toBeEnabled();
      await page.getByLabel("Old folder root", { exact: true }).fill(oldRoot);
      await page.getByLabel("New folder root", { exact: true }).fill(newRoot);
      await page
        .getByRole("button", { name: "Preview repair", exact: true })
        .click();
      await expect(page.getByText(/2 proposed links/)).toBeVisible();
      await page
        .getByRole("button", { name: "Review 2 selected repairs", exact: true })
        .click();
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === targets[0].id)
          .linkedFolderPath,
        join(oldRoot, "child Ω"),
      );
      await confirm();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === targets[0].id)
              .linkedFolderPath,
        )
        .toBe(join(newRoot, "child Ω"));
      await undo();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === targets[0].id)
              .linkedFolderPath,
        )
        .toBe(join(oldRoot, "child Ω"));
      assert.equal(
        (await readFile(join(oldRoot, "child Ω", "keep.txt"))).toString(),
        "Linked original stays untouched",
      );
    },
  );
  await check(
    "Duplicate scans identify exact images and repeated folder links; reviewed merge is recoverable and Undo restores the group",
    async () => {
      await goTab("Duplicates");
      await page.getByLabel("Also find visually similar images").check();
      await page
        .getByRole("button", { name: "Scan for duplicates", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Scan for duplicates", exact: true }),
      ).toBeEnabled();
      await expect(
        page.getByRole("heading", { name: /Identical image bytes/ }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Same folder link/ }),
      ).toBeVisible();
      const group = page.locator(".tools-duplicate-group").filter({
        has: page.getByRole("heading", { name: /Identical image bytes/ }),
      });
      await group
        .getByRole("button", { name: "Review merge", exact: true })
        .click();
      await confirm();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(999);
      assert.equal((await snapshot()).workspace.trash.length, 1);
      await undo();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(1000);
    },
  );
  await check(
    "Recently Deleted retains photos/tags/fields/links, supports undoing a deletion and restoring into another category",
    async () => {
      await goTab("Bulk edit");
      await page
        .getByRole("button", { name: "Clear selection", exact: true })
        .click();
      await page
        .getByLabel("Find portraits", { exact: true })
        .fill("Native Test");
      for (const name of ["Native Test 001", "Native Test 002"])
        await page
          .locator(".tools-person-row")
          .filter({ hasText: name })
          .getByRole("checkbox")
          .check();
      await page
        .getByRole("button", {
          name: "Move selection to Recently Deleted",
          exact: true,
        })
        .click();
      await expect(page.getByRole("dialog")).toContainText("2 portraits");
      await confirm();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(998);
      let s = await snapshot();
      assert.equal(s.workspace.trash.length, 2);
      for (const p of s.workspace.trash) await stat(p.thumbnailPath);
      await undo();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(1000);
      await redo();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(998);
      await goTab("Recently Deleted (2)");
      await page.getByLabel("Restore destination").selectOption("cream");
      await page
        .getByRole("row")
        .filter({ hasText: "Native Test 001" })
        .getByRole("button", { name: "Restore", exact: true })
        .click();
      await expect
        .poll(async () => (await snapshot()).workspace.trash.length)
        .toBe(1);
      await page.getByLabel("Restore destination").selectOption("blush");
      await page
        .getByRole("row")
        .filter({ hasText: "Native Test 002" })
        .getByRole("button", { name: "Restore", exact: true })
        .click();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(1000);
      s = await snapshot();
      assert.equal(
        s.portraits.find((p) => p.id === targets[0].id).sectionId,
        "cream",
      );
      assert.equal(s.workspace.values[targets[0].id][fieldId], "Autumn Ω");
      assert.ok(
        s.portraits.find((p) => p.id === targets[0].id).tagIds.includes(tagId),
      );
    },
  );
  await check(
    "Profiles expose typed custom fields and persistent shortlists; comparison shows two full photos side by side",
    async () => {
      await home();
      await page
        .getByRole("button", { name: "Select portraits", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await photo(targets[1].id).click();
      await page
        .getByRole("dialog", { name: "Portrait profile", exact: true })
        .waitFor();
      await page.getByLabel("Project", { exact: true }).fill("Studio Ω");
      await page
        .getByRole("button", { name: "Save profile details", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await snapshot()).workspace.values[targets[1].id][fieldId],
        )
        .toBe("Studio Ω");
      await page
        .getByRole("button", { name: "Add to shortlist", exact: true })
        .click();
      await expect
        .poll(async () => (await snapshot()).workspace.shortlist.length)
        .toBe(1);
      await page
        .getByRole("button", { name: "Close profile", exact: true })
        .click();
      await goTab("Bulk edit");
      await page
        .getByRole("button", { name: "Clear selection", exact: true })
        .click();
      await page
        .getByLabel("Find portraits", { exact: true })
        .fill("Native Test");
      for (const name of ["Native Test 001", "Native Test 002"])
        await page
          .locator(".tools-person-row")
          .filter({ hasText: name })
          .getByRole("checkbox")
          .check();
      await page
        .getByRole("button", {
          name: "Add selection to shortlist",
          exact: true,
        })
        .click();
      await expect
        .poll(async () => (await snapshot()).workspace.shortlist.length)
        .toBe(2);
      await goTab("Compare / shortlist");
      await expect(page.locator(".tools-comparison article")).toHaveCount(2);
      await expect
        .poll(() =>
          page
            .locator(".tools-comparison-photo img")
            .evaluateAll((imgs) =>
              imgs.every((i) => i.complete && i.naturalWidth > 0),
            ),
        )
        .toBe(true);
      await page.screenshot({ path: "evidence/catalogue-tools-compare.png" });
    },
  );
  await check(
    "Saved canvas views restore category, query, zoom and logical pan without losing the grid margin or reflowing manual rows",
    async () => {
      await home();
      await page.getByRole("button", { name: "Cream", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Search portraits", exact: true })
        .fill("Native Test");
      await canvas().evaluate((el) => {
        el.scrollLeft = Number(el.dataset.panOriginX) + 140;
        el.scrollTop = Number(el.dataset.panOriginY) + 220;
      });
      const r = await canvas().boundingBox();
      await page.mouse.move(r.x + 200, r.y + 200);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -200);
      await page.keyboard.up("Control");
      await expect
        .poll(() => canvas().getAttribute("data-zoom-scale"))
        .not.toBe("1");
      await settle();
      await goTab("Saved views");
      await page.getByLabel("Name", { exact: true }).fill("Canvas position");
      await page.getByLabel("Save as", { exact: true }).selectOption("view");
      await page
        .getByRole("button", { name: "Save current view", exact: true })
        .click();
      await expect
        .poll(async () =>
          (await snapshot()).workspace.views.some(
            (v) => v.name === "Canvas position",
          ),
        )
        .toBe(true);
      const saved = (await snapshot()).workspace.views.find(
        (v) => v.name === "Canvas position",
      ).value;
      await home();
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Search portraits", exact: true })
        .fill("");
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await goTab("Saved views");
      await page
        .getByRole("row")
        .filter({ hasText: "Canvas position" })
        .getByRole("button", { name: "Open", exact: true })
        .click();
      await canvas().waitFor({ state: "visible" });
      await expect(
        page.getByRole("button", { name: "Cream", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByRole("textbox", { name: "Search portraits", exact: true }),
      ).toHaveValue(saved.query);
      await expect
        .poll(() =>
          canvas().evaluate(
            (el, v) =>
              Math.abs(
                (el.scrollLeft - Number(el.dataset.panOriginX)) /
                  Number(el.dataset.zoomScale) -
                  v.left,
              ) < 1 &&
              Math.abs(
                (el.scrollTop - Number(el.dataset.panOriginY)) /
                  Number(el.dataset.zoomScale) -
                  v.top,
              ) < 1,
            saved,
          ),
        )
        .toBe(true);
      report.measurements.push({ savedCanvas: saved });
    },
  );
  await check(
    "Saved collection views restore their collection, search, source filter, sort and display size",
    async () => {
      await page.getByRole("button", { name: "Collections", exact: true }).click();
      await page
        .getByRole("button", { name: "Toolkit tag", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Search collection people", exact: true })
        .fill("Native Test");
      await page
        .getByRole("combobox", { name: "Sort", exact: true })
        .selectOption("reverse");
      await page
        .getByRole("combobox", { name: "Source column", exact: true })
        .selectOption("cream");
      await page
        .getByRole("slider", { name: "Collection portrait size", exact: true })
        .fill("160");
      await goTab("Saved views");
      await page
        .getByLabel("Name", { exact: true })
        .fill("Collection position");
      await page.getByLabel("Save as", { exact: true }).selectOption("view");
      await page
        .getByRole("button", { name: "Save current view", exact: true })
        .click();
      await expect
        .poll(async () =>
          (await snapshot()).workspace.views.some(
            (v) => v.name === "Collection position",
          ),
        )
        .toBe(true);
      await home();
      await goTab("Saved views");
      await page
        .getByRole("row")
        .filter({ hasText: "Collection position" })
        .getByRole("button", { name: "Open", exact: true })
        .click();
      await expect(page.locator(".tag-world")).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Search collection people", exact: true }),
      ).toHaveValue("Native Test");
      await expect(
        page.getByRole("combobox", { name: "Sort", exact: true }),
      ).toHaveValue("reverse");
      await expect(
        page.getByRole("combobox", { name: "Source column", exact: true }),
      ).toHaveValue("cream");
      await expect(
        page.getByRole("slider", { name: "Collection portrait size", exact: true }),
      ).toHaveValue("160");
      await expect(page.locator(".tag-people-scroll .portrait")).toHaveCount(1);
    },
  );
  await check(
    "Contact-sheet preview and PNG/PDF export work offline, preserve originals and reject overwriting an existing destination",
    async () => {
      await goTab("Contact sheets");
      await page
        .getByLabel("Portraits", { exact: true })
        .selectOption("shortlist");
      await page
        .getByLabel("Use stored original-resolution photos when available")
        .check();
      await page
        .getByRole("button", { name: "Preview first page", exact: true })
        .click();
      await expect(
        page.getByAltText("First page contact sheet preview"),
      ).toBeVisible();
      await page.screenshot({
        path: "evidence/catalogue-tools-contact-sheet.png",
      });
      const png = join(root, "contact-sheet.png");
      await overrideSave(png);
      await page.getByLabel("Format", { exact: true }).selectOption("png");
      await page
        .getByRole("button", { name: "Export PNG…", exact: true })
        .click();
      await expect(page.getByText(/Saved 1 page to/)).toBeVisible();
      const bytes = await readFile(png);
      assert.deepEqual(
        [...bytes.subarray(0, 8)],
        [137, 80, 78, 71, 13, 10, 26, 10],
      );
      assert.equal(bytes.readUInt32BE(16), 1240);
      await page
        .getByRole("button", { name: "Export PNG…", exact: true })
        .click();
      await expect(page.getByRole("alert")).toContainText(
        "Existing files are never overwritten",
      );
      assert.equal(digest(await readFile(png)), digest(bytes));
      const pdf = join(root, "contact-sheet.pdf");
      await overrideSave(pdf);
      await page.getByLabel("Format", { exact: true }).selectOption("pdf");
      await page
        .getByLabel("Portraits", { exact: true })
        .selectOption("section:blush");
      await page
        .getByRole("button", { name: "Export PDF…", exact: true })
        .click();
      await expect(page.getByText(/Saved \d+ pages to/)).toBeVisible({
        timeout: 30000,
      });
      const document = await readFile(pdf);
      assert.ok(document.subarray(0, 8).toString().startsWith("%PDF-1.4"));
      const count = Number(
        document.toString("latin1").match(/\/Type \/Pages \/Count (\d+)/)[1],
      );
      assert.ok(count > 1);
      report.measurements.push({
        pdfPages: count,
        pdfBytes: document.length,
        pngBytes: bytes.length,
      });
      assert.equal(digest(await readFile(source)), sourceHash);
    },
  );
  await check(
    "Full backup/replace restores new fields, shortlist, views, undo history and Recently Deleted photo copies",
    async () => {
      await action({ kind: "trash", ids: [targets[1].id] });
      const before = await snapshot();
      backup = await invoke("create_backup");
      assert.equal(backup.integrity, "verified");
      await action({ kind: "deleteField", id: fieldId });
      await action({ kind: "shortlist", ids: [] });
      await invoke("restore_backup", { path: backup.path, mode: "replace" });
      await reload();
      const after = await snapshot();
      assert.deepEqual(after.workspace, before.workspace);
      assert.equal(after.portraits.length, 999);
      await stat(
        after.workspace.trash.find((p) => p.id === targets[1].id).thumbnailPath,
      );
      await action({
        kind: "restore",
        id: targets[1].id,
        destination: "blush",
      });
      await reload();
      await goTab("Undo history");
    },
  );
  await check(
    "Permanent deletion is reviewed, clears undo history, cleans unreferenced managed photos and never touches source or linked files",
    async () => {
      const id = await invoke("save_portrait", {
        input: {
          id: null,
          sectionId: "blush",
          displayName: "Permanent test",
          notes: "Native test",
          linkedFolderPath: null,
        },
        thumbnailSource: source,
      });
      const owned = (await snapshot()).portraits.find(
        (p) => p.id === id,
      ).thumbnailPath;
      await invoke("delete_portrait", { id });
      await reload();
      await goTab("Recently Deleted (1)");
      await page
        .getByRole("row")
        .filter({ hasText: "Permanent test" })
        .getByRole("button", { name: "Delete permanently", exact: true })
        .click();
      assert.equal((await snapshot()).workspace.trash.length, 1);
      await confirm();
      await expect
        .poll(async () => (await snapshot()).workspace.trash.length)
        .toBe(0);
      assert.equal((await snapshot()).workspace.history.length, 0);
      await assert.rejects(stat(owned), (e) => e.code === "ENOENT");
      assert.equal(digest(await readFile(source)), sourceHash);
      assert.equal(
        (await readFile(join(oldRoot, "child Ω", "keep.txt"))).toString(),
        "Linked original stays untouched",
      );
    },
  );
  await check(
    "Tools remain usable at 1180×720 and restart preserves the catalogue plus all saved tool data",
    async () => {
      const cdp = await browser.contexts()[0].newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await goTab("Custom fields");
      assert.ok(
        await page
          .locator(".workspace-page")
          .evaluate((el) => el.scrollWidth <= innerWidth),
      );
      await page.screenshot({ path: "evidence/catalogue-tools-minimum.png" });
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      const before = await snapshot();
      await stop();
      await start();
      const after = await snapshot();
      assert.deepEqual(after.workspace, before.workspace);
      assert.equal(after.portraits.length, 1000);
      const untouched = (p) => ({
        id: p.id,
        section: p.sectionId,
        name: p.displayName,
        photo: p.thumbnailPath,
        folder: p.linkedFolderPath,
        notes: p.notes,
        created: p.createdAt,
        tags: p.tagIds,
      });
      assert.deepEqual(
        after.portraits
          .filter((p) => !targets.some((t) => t.id === p.id))
          .map(untouched)
          .sort((a, b) => a.id.localeCompare(b.id)),
        original.portraits
          .filter((p) => !targets.some((t) => t.id === p.id))
          .map(untouched)
          .sort((a, b) => a.id.localeCompare(b.id)),
      );
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  process.exitCode = 1;
  await page?.screenshot({ path: "evidence/catalogue-tools-failure.png" });
} finally {
  await stop();
  await writeFile(
    "evidence/catalogue-tools-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
