import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile, stat } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/image-import-${Date.now()}`);
await mkdir(root, { recursive: true });
const bytesA = await readFile("demo/portraits/001.jpg");
const bytesB = await readFile("demo/portraits/002.jpg");
const bytesPng = await readFile("reference/organisation-reference.png");
const originalA = join(root, "Amélie Ω.jpg"),
  originalB = join(root, "Zoë.JPEG"),
  originalPng = join(root, "Studio Mood.png");
await writeFile(originalA, bytesA);
await writeFile(originalB, bytesB);
await writeFile(originalPng, bytesPng);
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
async function start() {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9387",
    },
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9387/json/version")).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9387");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  if (child?.exitCode === null) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  await new Promise((r) => setTimeout(r, 350));
}
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function drop(target, files) {
  const handle = await target.elementHandle();
  await page.evaluate(
    ({ target, files }) => {
      const data = new DataTransfer();
      for (const file of files)
        data.items.add(
          new File([new Uint8Array(file.bytes)], file.name, {
            type: file.name.toLowerCase().endsWith(".png")
              ? "image/png"
              : "image/jpeg",
          }),
        );
      target.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
        }),
      );
      target.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
        }),
      );
    },
    { target: handle, files },
  );
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
try {
  await start();
  await check(
    "Dropping mixed JPG and PNG files previews names and creates thumbnails",
    async () => {
      await drop(page.locator('[data-section-id="blush"] .section-scroll'), [
        { name: "Amélie Ω.jpg", bytes: [...bytesA] },
        { name: "Zoë.JPEG", bytes: [...bytesB] },
        { name: "Studio Mood.png", bytes: [...bytesPng] },
      ]);
      const dialog = page.getByRole("dialog", { name: "Import portraits" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText("Amélie Ω", { exact: true })).toBeVisible();
      await page.screenshot({ path: "evidence/png-import-dialog.png" });
      await expect(
        dialog.getByText("Studio Mood", { exact: true }),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Import 3 portraits" }).click();
      await expect(dialog).toHaveCount(0);
      const rows = (await invoke("load_catalogue")).portraits;
      assert.deepEqual(
        rows.map((p) => p.displayName).sort(),
        ["Amélie Ω", "Zoë", "Studio Mood"].sort(),
      );
      assert.ok(rows.every((p) => p.sectionId === "blush" && p.thumbnailPath));
      for (const row of rows) {
        assert.ok((await stat(row.thumbnailPath)).isFile());
      }
      assert.deepEqual(await readFile(originalA), bytesA);
      assert.deepEqual(await readFile(originalB), bytesB);
      assert.deepEqual(await readFile(originalPng), bytesPng);
      assert.ok(
        rows
          .find((p) => p.displayName === "Studio Mood")
          .thumbnailPath.endsWith(".png"),
      );
      await expect(
        page.getByRole("option", { name: "Amélie Ω" }),
      ).toBeVisible();
      await expect(page.getByRole("option", { name: "Zoë" })).toBeVisible();
      await expect(
        page.getByRole("option", { name: "Studio Mood" }),
      ).toBeVisible();
      const decoded = await page.evaluate(
        async (paths) =>
          Promise.all(
            paths.map(async (path) => {
              const image = new Image();
              image.src = window.__TAURI_INTERNALS__.convertFileSrc(path);
              await image.decode();
              return image.naturalWidth > 0;
            }),
          ),
        rows.map((p) => p.thumbnailPath),
      );
      assert.deepEqual(decoded, [true, true, true]);
    },
  );
  await check(
    "Portrait drop replaces only its photo by default and can use filename as name",
    async () => {
      const before = (await invoke("load_catalogue")).portraits.find(
        (p) => p.displayName === "Amélie Ω",
      );
      const path = join(root, "linked folder Ω");
      await mkdir(path);
      await invoke("save_portrait", {
        input: {
          id: before.id,
          displayName: before.displayName,
          sectionId: before.sectionId,
          linkedFolderPath: path,
          notes: "Do not lose this note",
          tagIds: [],
        },
        thumbnailSource: null,
      });
      await page.reload();
      const card = page.getByRole("option", { name: "Amélie Ω" });
      await drop(card, [{ name: "New name.png", bytes: [...bytesPng] }]);
      const dialog = page.getByRole("dialog", {
        name: "Replace portrait photo",
      });
      await expect(dialog.getByLabel(/Use filename as name/)).not.toBeChecked();
      await dialog.getByRole("button", { name: "Replace photo" }).click();
      await expect(dialog).toHaveCount(0);
      const unchanged = (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === before.id,
      );
      assert.equal(unchanged.displayName, "Amélie Ω");
      assert.equal(unchanged.linkedFolderPath, path);
      assert.equal(unchanged.notes, "Do not lose this note");
      assert.notEqual(unchanged.thumbnailPath, before.thumbnailPath);
      assert.ok(unchanged.thumbnailPath.endsWith(".png"));
      await drop(page.getByRole("option", { name: "Amélie Ω" }), [
        { name: "Final name.jpg", bytes: [...bytesA] },
      ]);
      const rename = page.getByRole("dialog", {
        name: "Replace portrait photo",
      });
      await rename.getByLabel(/Use filename as name/).check();
      await rename.getByRole("button", { name: "Replace photo" }).click();
      await expect(rename).toHaveCount(0);
      const after = (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === before.id,
      );
      assert.equal(after.displayName, "Final name");
      assert.equal(after.linkedFolderPath, path);
      assert.equal(after.notes, "Do not lose this note");
      assert.ok((await stat(path)).isDirectory());
    },
  );
  await check(
    "Invalid PNG is rejected without adding a card and can be retried safely",
    async () => {
      await drop(page.locator('[data-section-id="cream"] .section-scroll'), [
        { name: "Valid First.jpg", bytes: [...bytesA] },
        { name: "Broken.png", bytes: [1, 2, 3, 4] },
      ]);
      const dialog = page.getByRole("dialog", { name: "Import portraits" });
      await dialog.getByRole("button", { name: "Import 2 portraits" }).click();
      await expect(dialog.getByRole("alert")).toContainText("1 of 2 saved");
      assert.equal(
        (await invoke("load_catalogue")).portraits.filter(
          (p) => p.displayName === "Valid First",
        ).length,
        1,
      );
      assert.equal(
        (await invoke("load_catalogue")).portraits.some(
          (p) => p.displayName === "Broken",
        ),
        false,
      );
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await drop(page.locator('[data-section-id="cream"] .section-scroll'), [
        { name: "Recovered.jpg", bytes: [...bytesB] },
      ]);
      await page
        .getByRole("dialog", { name: "Import portraits" })
        .getByRole("button", { name: "Import 1 portrait" })
        .click();
      await expect(
        page.getByRole("dialog", { name: "Import portraits" }),
      ).toHaveCount(0);
      assert.equal((await invoke("load_catalogue")).portraits.length, 5);
    },
  );
  await check(
    "Native picker paths use the same owned thumbnail import",
    async () => {
      await invoke("save_portrait", {
        input: {
          id: null,
          sectionId: "powder",
          displayName: "Picker path sample",
          linkedFolderPath: null,
          notes: "",
        },
        thumbnailSource: originalA,
      });
      const row = (await invoke("load_catalogue")).portraits.find(
        (person) => person.displayName === "Picker path sample",
      );
      assert.equal(row.sectionId, "powder");
      assert.ok((await stat(row.thumbnailPath)).isFile());
      assert.deepEqual(await readFile(originalA), bytesA);
      await invoke("save_portrait", {
        input: {
          id: null,
          sectionId: "powder",
          displayName: "Picker PNG path sample",
          linkedFolderPath: null,
          notes: "",
        },
        thumbnailSource: originalPng,
      });
      const png = (await invoke("load_catalogue")).portraits.find(
        (person) => person.displayName === "Picker PNG path sample",
      );
      assert.ok(png.thumbnailPath.endsWith(".png"));
      assert.ok((await stat(png.thumbnailPath)).isFile());
      assert.deepEqual(await readFile(originalPng), bytesPng);
    },
  );
  const beforeRestart = await invoke("load_catalogue");
  await stop();
  await start();
  await check(
    "Restart preserves imported names, sections and photos",
    async () => {
      const after = await invoke("load_catalogue");
      assert.deepEqual(after.portraits, beforeRestart.portraits);
      assert.deepEqual(report.errors, []);
      await page.screenshot({ path: "evidence/png-import-native.png" });
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.errors.push(String(error.stack ?? error));
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/png-import-native.json",
    JSON.stringify(report, null, 2),
  );
}
