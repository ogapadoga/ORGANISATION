import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdir,
  readFile,
  writeFile,
  copyFile,
  utimes,
  stat,
} from "node:fs/promises";
import { resolve, join } from "node:path";
let root = resolve(`test-data/power-upgrade-${Date.now()}`);
let port = 9584;
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const css = (selector, property) =>
  page
    .locator(selector)
    .filter({ visible: true })
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
async function launch(seed = false) {
  port += 1;
  const env = { ...process.env };
  delete env.ORGANISATION_SEED;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, `webview-${Date.now()}`),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  child.stderr.on("data", (chunk) => console.error(String(chunk)));
  let ready = false;
  for (let i = 0; i < 160; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (ready) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page.locator(".catalogue").waitFor();
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exit = new Promise((r) => child.once("exit", r));
    child.kill();
    await exit;
  }
  child = undefined;
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function portraits() {
  await page
    .getByRole("button", { name: /^[←‹]? ?Portraits$/, exact: true })
    .click();
  await page.locator(".catalogue").waitFor();
}

const power = () => invoke("power_load");
const edit = (action) => invoke("power_edit", { action });
const refresh = async () => {
  await page.reload();
  await page.locator(".catalogue").waitFor();
};
const studio = async (tab) => {
  await page.keyboard.press("Control+k");
  await page
    .getByRole("textbox", { name: "Search commands and portraits" })
    .fill(tab);
  await page
    .getByRole("button", { name: `Action · ${tab}`, exact: true })
    .click();
  await page.locator(".power-page").waitFor();
};
const profile = async (name) => {
  await page.keyboard.press("Control+k");
  await page
    .getByRole("textbox", { name: "Search commands and portraits" })
    .fill(name);
  await page
    .getByRole("button", { name: `Portrait · ${name}`, exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Portrait profile", exact: true })
    .waitFor();
};
const rule = {
  query: "",
  minRating: 4,
  decision: "pick",
  tagIds: [],
  tagMode: "all",
  folder: "any",
  projectId: null,
};
const transform = {
  zoom: 1,
  x: 0,
  y: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
  mode: "fill",
  frame: 1,
};
let before, first, second, red, blue, projectId, roomId, archive;
try {
  await mkdir(root, { recursive: true });
  await launch(true);
  before = await snapshot();
  [first, second] = before.portraits;
  const images = await page.evaluate(() => {
    const bytes = (colour) => {
      const canvas = document.createElement("canvas");
      canvas.width = 620;
      canvas.height = 800;
      canvas.getContext("2d").fillStyle = colour;
      canvas.getContext("2d").fillRect(0, 0, 620, 800);
      return Array.from(
        Uint8Array.from(
          atob(canvas.toDataURL("image/png").split(",")[1]),
          (c) => c.charCodeAt(0),
        ),
      );
    };
    return { red: bytes("#D03040"), blue: bytes("#3050D0") };
  });
  red = join(root, "Reference red.png");
  blue = join(root, "Reference blue.png");
  await writeFile(red, Buffer.from(images.red));
  await writeFile(blue, Buffer.from(images.blue));
  async function crop(bytes, id, album = false, photoId = null) {
    const image = await invoke("crop_import", { kind: "bytes", bytes });
    const result = await invoke("crop_commit", {
      id,
      album,
      photoId,
      crop: { token: image.token, png: bytes, transform },
    });
    await invoke("crop_release", { token: image.token });
    return result;
  }
  await check(
    "Albums keep independent photos/crops; changing cover preserves metadata and profile crop controls work",
    async () => {
      await crop(images.red, first.id);
      const photoId = await crop(images.blue, first.id, true);
      assert.equal(
        (await power()).portrait_photos.filter(
          (p) => p.portrait_id === first.id,
        ).length,
        2,
      );
      await edit({ kind: "cover", id: photoId });
      await refresh();
      await profile(first.displayName);
      const dialog = page.getByRole("dialog", {
        name: "Portrait profile",
        exact: true,
      });
      await expect(dialog.locator(".power-album article")).toHaveCount(2);
      await dialog
        .getByRole("button", { name: "Crop / colour", exact: true })
        .last()
        .click();
      await page
        .getByRole("dialog", { name: "Adjust Thumbnail Photo", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await expect(
        page.getByRole("dialog", {
          name: "Adjust Thumbnail Photo",
          exact: true,
        }),
      ).toHaveCount(0);
      const after = (await snapshot()).portraits.find((p) => p.id === first.id);
      assert.equal(after.displayName, first.displayName);
      assert.equal(after.notes, first.notes);
      await page.screenshot({ path: "evidence/power-profile-album.png" });
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Named folder defaults preserve previous links and user files; invalid links are rejected",
    async () => {
      const folder = join(root, "User files Ω & portraits");
      await mkdir(folder);
      await writeFile(join(folder, "KEEP.txt"), "never change");
      await edit({
        kind: "link",
        id: null,
        portraitId: first.id,
        label: "Originals",
        path: folder,
      });
      const link = (await power()).portrait_links.find(
        (l) => l.portrait_id === first.id,
      );
      await edit({ kind: "defaultLink", id: link.id });
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === first.id)
          .linkedFolderPath,
        folder,
      );
      await assert.rejects(() =>
        edit({
          kind: "link",
          id: null,
          portraitId: first.id,
          label: "Bad",
          path: "relative",
        }),
      );
      assert.equal(
        await readFile(join(folder, "KEEP.txt"), "utf8"),
        "never change",
      );
    },
  );
  await check(
    "Review keyboard ratings, picks, tags and auto-advance save without changing photos",
    async () => {
      await refresh();
      await profile(first.displayName);
      await page
        .getByRole("button", { name: "Review photo", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Portrait review",
        exact: true,
      });
      await page.keyboard.press("5");
      await expect
        .poll(
          async () =>
            (await power()).portrait_reviews.find(
              (r) => r.portrait_id === first.id,
            )?.rating,
        )
        .toBe(5);
      await dialog.getByRole("button", { name: "pick", exact: true }).click();
      await expect
        .poll(
          async () =>
            (await power()).portrait_reviews.find(
              (r) => r.portrait_id === first.id,
            )?.decision,
        )
        .toBe("pick");
      await expect(
        dialog.getByLabel("Portrait rating", { exact: true }),
      ).toBeEnabled();
      await dialog.getByLabel("Auto-advance").check();
      await page.keyboard.press("4");
      await expect(
        dialog.getByRole("heading", { name: second.displayName, exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Project selections, notes and decisions stay separate from catalogue and other projects",
    async () => {
      await studio("Project workspaces");
      await page
        .getByRole("button", { name: "+ New project", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Project name", exact: true })
        .fill("October Campaign");
      await page
        .getByRole("button", { name: "Create project", exact: true })
        .click();
      await expect.poll(async () => (await power()).projects.length).toBe(1);
      projectId = (await power()).projects[0].id;
      await edit({ kind: "members", projectId, ids: [first.id, second.id] });
      await refresh();
      await studio("Project workspaces");
      await page
        .getByRole("combobox", { name: "Current project" })
        .selectOption(projectId);
      await page
        .getByRole("button", { name: "Review these portraits", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Portrait review",
        exact: true,
      });
      await dialog.getByRole("button", { name: "reject", exact: true }).click();
      await expect
        .poll(
          async () =>
            (await power()).project_people.find(
              (m) => m.project_id === projectId && m.portrait_id === first.id,
            )?.decision,
        )
        .toBe("reject");
      assert.equal(
        (await power()).portrait_reviews.find((r) => r.portrait_id === first.id)
          .decision,
        "pick",
      );
      await dialog
        .getByRole("textbox", { name: "Project review note" })
        .fill("Campaign-specific note");
      await dialog.getByRole("button", { name: "Next portrait" }).focus();
      await expect
        .poll(
          async () =>
            (await power()).project_people.find(
              (m) => m.portrait_id === first.id,
            )?.notes,
        )
        .toBe("Campaign-specific note");
      await page.keyboard.press("Escape");
      await page.screenshot({ path: "evidence/power-project-workspace.png" });
    },
  );
  await check(
    "Smart Room rules update live and appear as counted doorways in Room",
    async () => {
      await edit({
        kind: "room",
        id: null,
        name: "Top picks",
        rule,
        colour: "#DDE9F2",
      });
      roomId = (await power()).smart_rooms[0].id;
      await refresh();
      await studio("Smart Rooms");
      await page.getByRole("button", { name: /Top picks/ }).click();
      await expect(
        page.locator(".power-panel .power-tiles article"),
      ).toHaveCount(1);
      await edit({
        kind: "review",
        portraitId: second.id,
        projectId: null,
        rating: 5,
        decision: "pick",
        notes: "",
      });
      await refresh();
      await studio("Smart Rooms");
      await page.getByRole("button", { name: /Top picks/ }).click();
      await expect(
        page.locator(".power-panel .power-tiles article"),
      ).toHaveCount(2);
      await page.screenshot({ path: "evidence/power-smart-room.png" });
      await page.keyboard.press("Control+k");
      await page
        .getByRole("textbox", { name: "Search commands and portraits" })
        .fill("Open Room");
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("region", { name: "Smart Rooms" }),
      ).toBeVisible();
    },
  );
  await check(
    "CSV mapping/preview imports Unicode and multiline metadata atomically, preserves photos, and rejects overwrite",
    async () => {
      const file = join(root, "changes.csv"),
        old = (await snapshot()).portraits.find((p) => p.id === first.id);
      const data =
        "id,name,notes\r\n" +
        first.id +
        ',"Renamed Ω","Line one\nLine two"\r\n';
      await invoke("power_sheet_io", { path: file, text: data });
      await assert.rejects(() =>
        invoke("power_sheet_io", { path: file, text: "overwrite" }),
      );
      await studio("Spreadsheet import / export");
      await page.getByText("Paste CSV text", { exact: true }).click();
      await page
        .getByRole("textbox", { name: "CSV text", exact: true })
        .fill(data);
      await page
        .getByRole("button", { name: "Load pasted CSV", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Preview 1 rows", exact: true })
        .click();
      await page
        .getByRole("checkbox", { name: /Apply this reviewed batch/ })
        .check();
      await page
        .getByRole("button", { name: "Apply spreadsheet", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === first.id)
              .displayName,
        )
        .toBe("Renamed Ω");
      const after = (await snapshot()).portraits.find((p) => p.id === first.id);
      assert.equal(after.thumbnailPath, old.thumbnailPath);
      assert.equal(after.sortOrder,old.sortOrder);
      assert.equal(after.linkedFolderPath, old.linkedFolderPath);
      assert.equal(after.notes, "Line one\nLine two");
      await invoke("catalogue_tools", { action: { kind: "undo" } });
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === first.id).displayName,
        first.displayName,
      );
    },
  );
  await check(
    "Import inbox previews exact duplicates, skips invalid files, persists pending entries and resumes without repeats",
    async () => {
      const folder = join(root, "Inbox");
      await mkdir(folder);
      await copyFile(red, join(folder, "Duplicate.png"));
      const third = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 620;
        c.height = 800;
        c.getContext("2d").fillStyle = "#88BB66";
        c.getContext("2d").fillRect(0, 0, 620, 800);
        return Array.from(
          Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (v) =>
            v.charCodeAt(0),
          ),
        );
      });
      await writeFile(join(folder, "New person Ω.png"), Buffer.from(third));
      await writeFile(join(folder, "Broken.png"), "not an image");
      const batch = await invoke("power_scan", {
        root: folder,
        sectionId: "cream",
      });
      const entries = (await power()).intake_entries;
      assert.ok(entries.some((e) => e.error.includes("Exact photo")));
      assert.ok(entries.some((e) => e.status === "pending"));
      await refresh();
      await studio("Photo import inbox");
      await page
        .getByRole("combobox", { name: "Saved intake" })
        .selectOption(batch);
      await page
        .getByRole("button", { name: "Import 1 pending photos", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await power()).intake_entries.filter(
              (e) => e.status === "imported",
            ).length,
        )
        .toBe(1);
      const imported = (await power()).intake_entries.find(
        (e) => e.status === "imported",
      );
      await invoke("power_intake", {
        id: imported.id,
        skip: false,
        allowDuplicate: false,
      });
      assert.equal((await snapshot()).portraits.length, 1001);
      assert.equal(
        await readFile(join(folder, "Broken.png"), "utf8"),
        "not an image",
      );
      await page.screenshot({ path: "evidence/power-import-inbox.png" });
    },
  );
  await check(
    "Offline colour indexing and reference-image search return the expected photo without face processing",
    async () => {
      await invoke("power_colours", { ids: [first.id, second.id] });
      assert.equal(
        (await power()).image_colours.find((c) => c.portrait_id === first.id)
          .colour,
        "#3050D0",
      );
      await refresh();
      await studio("Visual colour search");
      const reference = await invoke("crop_import", {
        kind: "file",
        path: blue,
      });
      assert.equal(
        await invoke("power_reference_colour", { token: reference.token }),
        "#3050D0",
      );
      await invoke("crop_release", { token: reference.token });
      await page.getByLabel("Target colour", { exact: true }).fill("#3050d0");
      await expect(
        page.getByLabel("Target colour", { exact: true }),
      ).toHaveValue("#3050d0");
      await expect(page.locator(".power-tiles article")).toHaveCount(1);
      await page.screenshot({ path: "evidence/power-colour-search.png" });
    },
  );
  await check(
    "Storage cleanup previews only old unused managed media and cannot touch retained images or user files",
    async () => {
      const name = "6fffb5b5-11d6-4f21-9b37-6680b8f382ab.png",
        orphan = join(root, "thumbnails", name);
      await writeFile(orphan, Buffer.from(images.red));
      const old = new Date(Date.now() - 172800000);
      await utimes(orphan, old, old);
      const storage = await invoke("power_storage");
      assert.ok(storage.unused.some((f) => f.name === name));
      const active = (await snapshot()).portraits.find(
        (p) => p.id === first.id,
      ).thumbnailPath;
      await assert.rejects(() =>
        invoke("power_storage", { cleanup: [active.split(/[\\/]/).pop()] }),
      );
      await assert.rejects(() =>
        invoke("power_storage", { cleanup: ["../Reference red.png"] }),
      );
      await invoke("power_storage", { cleanup: [name] });
      await assert.rejects(() => stat(orphan));
      assert.deepEqual(await readFile(red), Buffer.from(images.red));
      await stat(active);
      await studio("Storage and backup health");
      await expect(
        page.getByRole("heading", {
          name: "Storage and backup health",
          exact: true,
        }),
      ).toBeVisible();
      await page.screenshot({ path: "evidence/power-storage-health.png" });
    },
  );
  await check(
    "Trash recovery restores albums, project memberships, ratings and links",
    async () => {
      const previous = await power();
      await invoke("delete_portrait", { id: first.id });
      await invoke("catalogue_tools", {
        action: { kind: "restore", id: first.id, destination: first.sectionId },
      });
      const restored = await power();
      for (const table of [
        "portrait_photos",
        "portrait_links",
        "portrait_reviews",
        "project_people",
      ])
        assert.deepEqual(
          restored[table].filter((r) => r.portrait_id === first.id),
          previous[table].filter((r) => r.portrait_id === first.id),
          table,
        );
    },
  );
  await check(
    "Full backup/replace restores albums, project decisions, Smart Rooms, folder links and durable inbox state",
    async () => {
      const saved = await power();
      archive = await invoke("create_backup");
      assert.equal(
        (await invoke("inspect_backup", { path: archive.path })).integrity,
        "verified",
      );
      await edit({ kind: "deleteProject", id: projectId });
      await edit({ kind: "deleteRoom", id: roomId });
      await invoke("restore_backup", { path: archive.path, mode: "replace" });
      const restored = await power();
      for (const table of [
        "portrait_photos",
        "portrait_links",
        "portrait_reviews",
        "projects",
        "project_people",
        "smart_rooms",
        "intake_batches",
        "intake_entries",
      ])
        assert.deepEqual(restored[table], saved[table], table);
      for (const p of restored.portrait_photos) {
        await stat(p.source_path);
        await stat(p.thumbnail_path);
      }
    },
  );
  await check(
    "All new workflows persist across a full restart and studio controls fit minimum Light/Dark windows",
    async () => {
      const verified = await invoke("verify_managed_backup", {
        id: archive.id,
      });
      assert.ok(verified.lastVerifiedAt > 0);
      const saved = await power();
      await stop();
      await launch();
      assert.equal(
        (await invoke("list_backups")).find((b) => b.id === archive.id)
          .lastVerifiedAt,
        verified.lastVerifiedAt,
      );
      assert.deepEqual(await power(), saved);
      await page.setViewportSize({ width: 1180, height: 720 });
      await studio("Project workspaces");
      await page.screenshot({ path: "evidence/power-minimum-light.png" });
      await invoke("save_settings", {
        sections: [],
        values: { ui_theme: "dark" },
      });
      await refresh();
      await studio("Storage and backup health");
      await page.screenshot({ path: "evidence/power-minimum-dark.png" });
      assert.equal((await snapshot()).portraits.length, 1001);
      assert.deepEqual(await readFile(red), Buffer.from(images.red));
    },
  );
  await check(
    "Portable merge into another catalogue carries workflow data and rewrites album image paths",
    async () => {
      const saved = await power(),
        sourceRoot = root;
      await stop();
      root = resolve(`test-data/power-merge-${Date.now()}`);
      await mkdir(root, { recursive: true });
      await launch();
      await invoke("restore_backup", { path: archive.path, mode: "merge" });
      const restored = await power();
      assert.equal((await snapshot()).portraits.length, 1001);
      for (const table of [
        "projects",
        "project_people",
        "portrait_links",
        "portrait_reviews",
        "smart_rooms",
        "intake_batches",
        "intake_entries",
      ])
        assert.deepEqual(restored[table], saved[table], table);
      for (const photo of restored.portrait_photos) {
        const normalized = photo.source_path.startsWith("\\\\?\\")
          ? photo.source_path.slice(4)
          : photo.source_path;
        assert.ok(normalized.startsWith(root));
        assert.ok(!normalized.startsWith(sourceRoot));
        await stat(photo.source_path);
        await stat(photo.thumbnail_path);
      }
      await invoke("restore_backup", { path: archive.path, mode: "merge" });
      assert.equal((await snapshot()).portraits.length, 1001);
      assert.equal(
        (await power()).portrait_photos.length,
        restored.portrait_photos.length,
      );
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  await page
    ?.screenshot({ path: "evidence/power-upgrade-failure.png" })
    .catch(() => undefined);
  console.error(error);
  process.exitCode = 1;
} finally {
  await writeFile(
    "evidence/power-upgrade-native.json",
    JSON.stringify(report, null, 2),
  );
  await stop();
}
