import { installDeleteWordHandler } from "./delete-word-helper.mjs";
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/delete-all-${Date.now()}`),
  port = 9422;
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const source = resolve("demo/portraits/001.jpg"),
  sourceBytes = await readFile(source);
const folder = join(root, "Linked folder O'Neil 空间"),
  sentinel = join(folder, "keep.txt");
await mkdir(folder, { recursive: true });
await mkdir("evidence", { recursive: true });
await writeFile(sentinel, "Original linked folder file");
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const deletion = () =>
  page.getByRole("dialog", { name: "Delete all portraits?", exact: true });
const mainDelete = () =>
  page.getByRole("button", { name: "Delete all", exact: true });
const targetIds = (data, section) =>
  data.portraits.filter((p) => p.sectionId === section).map((p) => p.id);
async function launch(seed = false) {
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
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  page = context.pages()[0];
  await installDeleteWordHandler(page);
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
  // WebView's debugger can briefly outlive the app process; don't reconnect to
  // the old endpoint while the next isolated instance is starting.
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (error) {
      if (error instanceof TypeError) return;
      throw error;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("The isolated WebView debugger did not shut down.");
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function confirm(password = "jjk66nkn") {
  await deletion().getByRole("checkbox").check();
  await deletion()
    .getByLabel("Deletion password", { exact: true })
    .fill(password);
  await deletion()
    .getByRole("button", { name: "Delete all", exact: true })
    .click();
}
async function cancel() {
  await deletion().getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(deletion()).toHaveCount(0);
}

try {
  await launch(true);
  const initial = await snapshot();
  const a = initial.portraits.find((p) => p.sectionId === "blush"),
    b = initial.portraits.find((p) => p.sectionId === "powder"),
    c = initial.portraits.find((p) => p.sectionId === "cream");
  await invoke("save_portrait", {
    input: { ...a, linkedFolderPath: folder, notes: "Keep portrait notes" },
    thumbnailSource: source,
  });
  await invoke("save_portrait", {
    input: { ...b, linkedFolderPath: folder },
    thumbnailSource: source,
  });
  await invoke("save_board", {
    input: {
      id: null,
      displayName: "Keep board",
      sectionId: "boards",
      linkedFolderPath: folder,
      notes: "Keep board notes",
    },
    displayTitle: "Keep board",
    thumbnailSource: null,
  });
  await invoke("save_feedback", {
    input: {
      id: null,
      title: "Keep feedback",
      body: "Keep feedback notes",
      category: "next-release",
      priority: 1,
      status: "planned",
      archived: false,
      revision: 0,
    },
  });
  const collection = await invoke("save_tag", {
    input: {
      id: null,
      name: "Delete test collection",
      description: "Keep this collection",
      themeId: "lunar",
      overrides: {},
      pinned: false,
    },
  });
  const otherTag = await invoke("save_tag", {
    input: {
      id: null,
      name: "Keep collection",
      description: "Keep membership",
      themeId: "minimal",
      overrides: {},
      pinned: false,
    },
  });
  await invoke("assign_tags", {
    portraitIds: [a.id, b.id],
    tagIds: [collection],
    mode: "add",
  });
  await invoke("assign_tags", {
    portraitIds: [c.id],
    tagIds: [otherTag],
    mode: "add",
  });
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await expect
    .poll(
      async () =>
        (await snapshot()).portraits.find((p) => p.id === a.id)
          .lastFolderStatus,
    )
    .toBe("available");
  const before = await snapshot(),
    boards = await invoke("load_boards"),
    feedback = await invoke("load_feedback");
  const originalA = before.portraits.find((p) => p.id === a.id);
  const managedBytes = await readFile(originalA.thumbnailPath);
  const scoped = targetIds(before, "blush");
  let safety;
  await check(
    "All view cannot delete globally; selected category shows its full count, a red button and a masked password, with Cancel/Escape preserving records",
    async () => {
      await expect(mainDelete()).toBeDisabled();
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      const colour = await mainDelete().evaluate(
        (button) => getComputedStyle(button).backgroundColor,
      );
      assert.equal(colour, "rgb(184, 45, 65)");
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("No matching portraits for this filter");
      await mainDelete().click();
      await expect(deletion()).toContainText(`${scoped.length} portraits`);
      await expect(deletion()).toContainText("Blush");
      await expect(deletion().getByLabel("Deletion password")).toHaveAttribute(
        "type",
        "password",
      );
      await expect(
        deletion().getByRole("button", { name: "Delete all", exact: true }),
      ).toBeDisabled();
      await page.screenshot({ path: "evidence/delete-all-native.png" });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await expect(
        deletion().getByRole("button", { name: "Cancel", exact: true }),
      ).toBeInViewport();
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await cancel();
      await mainDelete().click();
      await page.keyboard.press("Escape");
      await expect(deletion()).toHaveCount(0);
      assert.deepEqual((await snapshot()).portraits, before.portraits);
    },
  );
  await check(
    "Wrong passwords are rejected in both the dialog and direct native command; same-count stale IDs cannot delete outside the scope",
    async () => {
      await mainDelete().click();
      await confirm("incorrect");
      await expect(deletion().getByRole("alert")).toContainText(
        "Incorrect password",
      );
      await expect(deletion().getByLabel("Deletion password")).toHaveValue("");
      await cancel();
      await assert.rejects(
        invoke("delete_all_portraits", {
          scope: { kind: "category", id: "blush" },
          password: "incorrect",
          expectedIds: scoped,
        }),
        (error) => String(error).includes("Incorrect password"),
      );
      await assert.rejects(
        invoke("delete_all_portraits", {
          scope: { kind: "category", id: "blush" },
          password: "jjk66nkn",
          expectedIds: [...scoped.slice(1), b.id],
        }),
        (error) => String(error).includes("changed"),
      );
      assert.deepEqual((await snapshot()).portraits, before.portraits);
      assert.equal(existsSync(join(root, "backups")), false);
    },
  );
  await check(
    "A failed recovery backup blocks deletion and leaves photos and linked files untouched",
    async () => {
      const blocked = join(root, "backups");
      await writeFile(blocked, "Fixture blocks backup directory");
      await mainDelete().click();
      await confirm();
      await expect(deletion().getByRole("alert")).toContainText(
        "Nothing was deleted",
      );
      assert.deepEqual((await snapshot()).portraits, before.portraits);
      assert.deepEqual(await readFile(originalA.thumbnailPath), managedBytes);
      await cancel();
      await unlink(blocked);
    },
  );
  await check(
    "Correct password deletes only the selected category's portraits, retains the category/tags/Boards/Feedback, and creates a verified complete safety backup",
    async () => {
      await mainDelete().click();
      await confirm();
      await expect(deletion()).toHaveCount(0, { timeout: 30000 });
      const after = await snapshot();
      assert.deepEqual(
        after.portraits,
        before.portraits.filter((p) => p.sectionId !== "blush"),
      );
      assert.deepEqual(after.sections, before.sections);
      assert.deepEqual(after.tags.tags, before.tags.tags);
      assert.deepEqual(await invoke("load_boards"), boards);
      assert.deepEqual(await invoke("load_feedback"), feedback);
      assert.equal(existsSync(originalA.thumbnailPath), true);
      assert.ok(
        (await invoke("load_catalogue")).workspace.trash.some(
          (p) => p.id === originalA.id,
        ),
      );
      assert.equal(
        await readFile(sentinel, "utf8"),
        "Original linked folder file",
      );
      const backups = await invoke("list_backups");
      assert.equal(backups.length, 1);
      safety = backups[0];
      const verified = await invoke("inspect_backup", { path: safety.path });
      assert.equal(verified.kind, "safety");
      assert.equal(verified.integrity, "verified");
      assert.equal(verified.portraitCount, 1000);
      assert.equal(verified.boardCount, 1);
      assert.equal(verified.feedbackCount, 1);
    },
  );
  await check(
    "Category deletion survives a full process restart without reseeding portraits",
    async () => {
      await stop();
      await launch();
      assert.equal((await snapshot()).portraits.length, 1000 - scoped.length);
      await expect(mainDelete()).toBeDisabled();
    },
  );
  await check(
    "The recovery backup restores all portrait metadata and exact photo bytes through Backup / Restore",
    async () => {
      await page.getByRole("button", { name: "Backup", exact: true }).click();
      await page
        .getByRole("button", { name: "Preview / Restore", exact: true })
        .click();
      const preview = page.getByRole("dialog", {
        name: "Restore preview",
        exact: true,
      });
      await expect(preview).toContainText("Integrity verified");
      await preview.getByRole("checkbox").check();
      await preview
        .getByRole("button", { name: "Restore backup", exact: true })
        .click();
      await expect(preview).toHaveCount(0, { timeout: 30000 });
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(1000);
      const restored = await snapshot();
      const stable = (p) => ({
        id: p.id,
        sectionId: p.sectionId,
        displayName: p.displayName,
        linkedFolderPath: p.linkedFolderPath,
        notes: p.notes,
        sortOrder: p.sortOrder,
        tagIds: p.tagIds,
      });
      assert.deepEqual(
        restored.portraits.map(stable),
        before.portraits.map(stable),
      );
      assert.deepEqual(
        await readFile(
          restored.portraits.find((p) => p.id === a.id).thumbnailPath,
        ),
        managedBytes,
      );
      await page
        .getByRole("dialog", { name: "Restore complete", exact: true })
        .getByRole("button", { name: "Done", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await page.getByRole("textbox", { name: "Search portraits" }).fill("");
    },
  );
  await check(
    "Collection Delete all is limited to its two members across categories, preserves the collection and unrelated memberships, and ignores search filters only after explicit review",
    async () => {
      const card = page.locator(`[data-portrait-id="${a.id}"]`).first();
      await card.scrollIntoViewIfNeeded();
      await card.focus();
      await page.keyboard.press("Enter");
      await page
        .getByRole("dialog", { name: "Portrait profile", exact: true })
        .getByRole("button", {
          name: "Open Delete test collection collection",
          exact: true,
        })
        .click();
      await page
        .getByRole("heading", { name: "Delete test collection", exact: true })
        .waitFor();
      await page
        .getByRole("textbox", { name: "Search collection people" })
        .fill("No match");
      await mainDelete().click();
      await expect(deletion()).toContainText("2 portraits");
      await expect(deletion()).toContainText("Delete test collection");
      await confirm();
      await expect(deletion()).toHaveCount(0, { timeout: 30000 });
      const after = await snapshot();
      assert.equal(after.portraits.length, 998);
      assert.ok(after.portraits.every((p) => p.id !== a.id && p.id !== b.id));
      const stable = (p) => ({
        id: p.id,
        sectionId: p.sectionId,
        displayName: p.displayName,
        notes: p.notes,
        linkedFolderPath: p.linkedFolderPath,
        tagIds: p.tagIds,
      });
      assert.deepEqual(
        after.portraits.map(stable),
        before.portraits
          .filter((p) => p.id !== a.id && p.id !== b.id)
          .map(stable),
      );
      assert.ok(after.tags.tags.some((tag) => tag.id === collection));
      assert.ok(
        after.tags.memberships.some(
          (member) => member.tagId === otherTag && member.portraitId === c.id,
        ),
      );
      assert.deepEqual(await invoke("load_boards"), boards);
      assert.deepEqual(await invoke("load_feedback"), feedback);
      await expect(mainDelete()).toBeDisabled();
    },
  );
  await check(
    "Collection deletion persists after restart, the password is never remembered, and original source/linked files remain byte-for-byte unchanged",
    async () => {
      await stop();
      await launch();
      assert.equal((await snapshot()).portraits.length, 998);
      await page.getByRole("button", { name: "Powder", exact: true }).click();
      await mainDelete().click();
      await expect(deletion().getByLabel("Deletion password")).toHaveValue("");
      await expect(deletion().getByRole("checkbox")).not.toBeChecked();
      await cancel();
      assert.deepEqual(await readFile(source), sourceBytes);
      assert.equal(
        await readFile(sentinel, "utf8"),
        "Original linked folder file",
      );
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  await page
    ?.screenshot({ path: "evidence/delete-all-failure.png" })
    .catch(() => {});
} finally {
  await stop();
  await writeFile(
    "evidence/delete-all-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
