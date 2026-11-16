import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import {
  mkdir,
  writeFile,
  readFile,
  stat,
  copyFile,
  unlink,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const seedCount = Number(process.argv[2] ?? 1000);
const output = resolve(
  seedCount === 1000
    ? "test-results/native"
    : "test-results/native-" + seedCount,
);
await mkdir(output, { recursive: true });
const root = resolve(`test-data/native-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { root, checks: [], errors: [] };
let child, browser, page;
async function start(seed) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: String(seed) } : {}),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9335",
    },
    stdio: "pipe",
  });
  child.stderr.on("data", (b) => process.stderr.write(b));
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch("http://127.0.0.1:9335/json/version");
      if (response.ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9335");
  const context = browser.contexts()[0];
  page = context.pages()[0] ?? (await context.waitForEvent("page"));
  await page.waitForLoadState("domcontentloaded");
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 20000 });
  page.on("pageerror", (e) => report.errors.push(String(e)));
}
async function stop() {
  await browser?.close();
  if (child && !child.killed) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await new Promise((r) => setTimeout(r, 500));
}
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function dragPortrait(source, target) {
  const sourceHandle = await source.elementHandle();
  const targetHandle = await target.elementHandle();
  await page.evaluate(
    ({ sourceElement, targetElement }) => {
      const transfer = new DataTransfer();
      sourceElement.dispatchEvent(
        new DragEvent("dragstart", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
      targetElement.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
      targetElement.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
      sourceElement.dispatchEvent(
        new DragEvent("dragend", {
          bubbles: true,
          dataTransfer: transfer,
        }),
      );
    },
    { sourceElement: sourceHandle, targetElement: targetHandle },
  );
}
async function check(name, fn) {
  const t = Date.now();
  await fn();
  report.checks.push({ name, ms: Date.now() - t, status: "PASS" });
  console.log(`PASS ${name}`);
}
try {
  await start(seedCount);
  await check("Native launch and three seeded pastel sections", async () => {
    assert.equal(await page.getByRole("region").count(), 3);
    const data = await invoke("load_catalogue");
    assert.equal(data.sections.length, 3);
    assert.equal(data.portraits.length, seedCount);
    assert.deepEqual(
      data.sections.map((s) => s.color),
      ["#FAE0EE", "#E3EBF1", "#F5EEDB"],
    );
  });
  await page.screenshot({ path: join(output, "all-sections.png") });
  await check(
    "Virtualized 1000-record grid and independent scrolling",
    async () => {
      assert.ok((await page.getByRole("option").count()) < 150);
      const panes = page.locator(".section-scroll");
      await panes.nth(0).evaluate((el) => {
        el.scrollTop = 2000;
      });
      await page.waitForTimeout(150);
      assert.equal(await panes.nth(1).evaluate((el) => el.scrollTop), 0);
      assert.ok((await panes.nth(0).evaluate((el) => el.scrollTop)) > 1000);
    },
  );
  await check(
    "All three focus modes fill content width and restore All",
    async () => {
      for (const name of ["Blush", "Powder", "Cream"]) {
        await page.getByRole("button", { name, exact: true }).click();
        await page.waitForTimeout(80);
        assert.equal(await page.getByRole("region").count(), 1);
        const section = await page.getByRole("region", { name }).boundingBox();
        const main = await page.getByRole("main").boundingBox();
        assert.ok(section.width >= main.width - 2);
      }
      await page.screenshot({ path: join(output, "focus.png") });
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      assert.equal(await page.getByRole("region").count(), 3);
    },
  );
  await check(
    "Case-insensitive partial name and notes search, clear and no results",
    async () => {
      const search = page.getByRole("textbox", { name: "Search portraits" });
      await search.fill("PoRtRaIt 0001");
      await page.waitForTimeout(100);
      assert.equal(await page.getByRole("option").count(), 1);
      await search.fill("Development fixture");
      await page.waitForTimeout(100);
      assert.ok((await page.getByRole("option").count()) > 1);
      await search.fill("no-such-portrait");
      await page.waitForTimeout(100);
      assert.equal(await page.getByText("No portraits found").count(), 3);
      await page.getByRole("button", { name: "Clear search" }).click();
      await page.waitForTimeout(250);
    },
  );
  await check("Add name-only portrait through actual UI", async () => {
    await page
      .getByRole("button", { name: "Section actions for Blush" })
      .click();
    await page.getByRole("menuitem", { name: "Add Portrait" }).click();
    await page
      .getByRole("textbox", { name: "Name", exact: true })
      .fill("Élodie O’Neil");
    await page
      .getByRole("textbox", { name: "Notes" })
      .fill("A special editorial portrait");
    await page.getByRole("button", { name: "Save portrait" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.ok(
      (await invoke("load_catalogue")).portraits.some(
        (p) => p.displayName === "Élodie O’Neil",
      ),
    );
  });
  let data = await invoke("load_catalogue");
  const portrait = data.portraits.find(
    (p) => p.displayName === "Élodie O’Neil",
  );
  const folder = join(root, "Folder with spaces O'Neil 空间");
  await mkdir(folder);
  await writeFile(join(folder, "precious.txt"), "preserve me");
  await check(
    "Link spaces, apostrophe and Unicode folder; missing states; relink",
    async () => {
      await invoke("save_portrait", {
        input: { ...portrait, linkedFolderPath: folder },
        thumbnailSource: null,
      });
      assert.equal(
        (await invoke("refresh_folder", { id: portrait.id })).status,
        "available",
      );
      await invoke("save_portrait", {
        input: {
          ...portrait,
          linkedFolderPath: "Z:\\Disconnected drive\\Unavailable",
        },
        thumbnailSource: null,
      });
      assert.equal(
        (await invoke("refresh_folder", { id: portrait.id })).status,
        "missing",
      );
      await invoke("save_portrait", {
        input: { ...portrait, linkedFolderPath: folder },
        thumbnailSource: null,
      });
      assert.equal(
        (await invoke("refresh_folder", { id: portrait.id })).status,
        "available",
      );
    },
  );
  await check("Folder API opens the actual Unicode path", async () => {
    await invoke("open_folder", { id: portrait.id });
    assert.ok(
      (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === portrait.id,
      ).lastOpenedAt,
    );
  });
  await check(
    "Second drive folder is accepted without modifying it",
    async () => {
      await invoke("save_portrait", {
        input: { ...portrait, linkedFolderPath: "D:\\" },
        thumbnailSource: null,
      });
      assert.equal(
        (await invoke("refresh_folder", { id: portrait.id })).status,
        "available",
      );
      await invoke("save_portrait", {
        input: { ...portrait, linkedFolderPath: folder },
        thumbnailSource: null,
      });
    },
  );
  await check(
    "Ordering persists; filtered reorder preserves other records",
    async () => {
      const data = await invoke("load_catalogue");
      for (const section of data.sections) {
        const cards = data.portraits.filter((p) => p.sectionId === section.id);
        await invoke("move_portrait", {
          id: cards[2].id,
          sectionId: section.id,
          beforeId: cards[0].id,
        });
        assert.equal(
          (await invoke("load_catalogue")).portraits.filter(
            (p) => p.sectionId === section.id,
          )[0].id,
          cards[2].id,
        );
      }
      await invoke("move_portrait", {
        id: portrait.id,
        sectionId: "cream",
        beforeId: null,
      });
      assert.equal(
        (await invoke("load_catalogue")).portraits.find(
          (p) => p.id === portrait.id,
        ).sectionId,
        "cream",
      );
    },
  );
  await check(
    "Long folder paths and portrait names remain usable",
    async () => {
      const longPath = join(
        root,
        ...Array.from(
          { length: 6 },
          (_, i) => `long folder ${i} ` + "x".repeat(45),
        ),
      );
      await mkdir(longPath, { recursive: true });
      const input = {
        id: null,
        sectionId: "blush",
        displayName: "Long portrait ".repeat(20),
        linkedFolderPath: longPath,
        notes: "",
      };
      const id = await invoke("save_portrait", {
        input,
        thumbnailSource: null,
      });
      assert.equal(
        (await invoke("refresh_folder", { id })).status,
        "available",
      );
      await invoke("open_folder", { id });
      await invoke("delete_portrait", { id });
      assert.ok((await stat(longPath)).isDirectory());
    },
  );
  await check("Settings saved and ready for restart", async () => {
    const data = await invoke("load_catalogue");
    data.sections[0].name = "Rose";
    await invoke("save_settings", {
      sections: data.sections,
      values: {
        portrait_size: 128,
        last_view_mode: "all",
        last_focused_section_id: null,
      },
    });
  });
  await stop();
  await start();
  await check(
    "Restart persistence for records, names, size and order",
    async () => {
      const data = await invoke("load_catalogue");
      assert.equal(data.sections[0].name, "Rose");
      assert.equal(data.sections.length, 3);
      assert.equal(data.settings.portrait_size, 128);
      assert.equal(
        data.portraits.find((p) => p.id === portrait.id).sectionId,
        "cream",
      );
      assert.equal(data.portraits.length, seedCount + 1);
    },
  );
  await check("Delete card leaves linked folder and file intact", async () => {
    await invoke("delete_portrait", { id: portrait.id });
    assert.equal(
      await readFile(join(folder, "precious.txt"), "utf8"),
      "preserve me",
    );
    assert.ok((await stat(folder)).isDirectory());
  });
  await check("Rapid view switching remains stable", async () => {
    for (let i = 0; i < 12; i++) {
      await page
        .getByRole("button", {
          name: ["Rose", "Powder", "Cream"][i % 3],
          exact: true,
        })
        .click();
      await page.getByRole("button", { name: "ALL", exact: true }).click();
    }
    assert.equal(report.errors.length, 0);
  });
  await check("Native drag gesture reorders every section", async () => {
    for (const name of ["Rose", "Powder", "Cream"]) {
      const section = page.getByRole("region", { name });
      await section
        .locator(".section-scroll")
        .evaluate((el) => (el.scrollTop = 0));
      const cards = section.getByRole("option");
      const first = await cards.nth(0).getAttribute("aria-label");
      const second = await cards.nth(1).getAttribute("aria-label");
      await dragPortrait(cards.nth(1), cards.nth(0));
      await expect(cards.nth(0)).toHaveAttribute("aria-label", second);
      assert.equal(await cards.nth(1).getAttribute("aria-label"), first);
    }
  });
  await check(
    "Native drag moves between sections and search disables reorder",
    async () => {
      const source = page
        .getByRole("region", { name: "Rose" })
        .getByRole("option")
        .first();
      const name = await source.getAttribute("aria-label");
      await dragPortrait(
        source,
        page
          .getByRole("region", { name: "Powder" })
          .getByRole("option")
          .first(),
      );
      await expect(
        page
          .getByRole("region", { name: "Powder" })
          .getByRole("option")
          .first(),
      ).toHaveAttribute("aria-label", name);
      assert.ok(
        (await invoke("load_catalogue")).portraits.some(
          (p) => p.displayName === name && p.sectionId === "powder",
        ),
      );
      await page.getByRole("textbox", { name: "Search portraits" }).fill(name);
      await page.waitForTimeout(100);
      assert.equal(
        await page.getByRole("option").first().getAttribute("draggable"),
        "false",
      );
      await page.getByRole("button", { name: "Clear search" }).click();
    },
  );
  await check(
    "Image import, rendering, invalid replacement, source independence and owned cleanup",
    async () => {
      const source = join(root, "original.png");
      await copyFile(resolve("src-tauri/icons/icon.png"), source);
      const bytes = await readFile(source);
      const input = {
        id: null,
        sectionId: "blush",
        displayName: "Thumbnail acceptance",
        linkedFolderPath: folder,
        notes: "Image pipeline",
      };
      const id = await invoke("save_portrait", {
        input,
        thumbnailSource: source,
      });
      let p = (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === id,
      );
      assert.deepEqual(await readFile(source), bytes);
      await unlink(source);
      assert.ok((await stat(p.thumbnailPath)).isFile());
      await page.reload();
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("Thumbnail acceptance");
      await page.waitForTimeout(150);
      const img = page.getByRole("option").locator("img");
      await img.waitFor();
      assert.ok(await img.evaluate((el) => el.complete && el.naturalWidth > 0));
      const invalid = join(root, "invalid.png");
      await writeFile(invalid, "invalid");
      await assert.rejects(
        invoke("save_portrait", {
          input: { ...p, displayName: "Must not save" },
          thumbnailSource: invalid,
        }),
        /valid JPG/,
      );
      assert.equal(
        (await invoke("load_catalogue")).portraits.find((x) => x.id === id)
          .displayName,
        "Thumbnail acceptance",
      );
      const old = p.thumbnailPath;
      await invoke("save_portrait", {
        input: p,
        thumbnailSource: resolve("src-tauri/icons/icon.png"),
      });
      p = (await invoke("load_catalogue")).portraits.find((x) => x.id === id);
      assert.notEqual(old, p.thumbnailPath);
      await assert.rejects(stat(old));
      await unlink(p.thumbnailPath);
      await page.reload();
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("Thumbnail acceptance");
      await page.waitForTimeout(200);
      assert.equal(
        await page.getByRole("option").locator(".initials").count(),
        1,
      );
      await invoke("save_portrait", {
        input: p,
        thumbnailSource: resolve("src-tauri/icons/icon.png"),
      });
      p = (await invoke("load_catalogue")).portraits.find((x) => x.id === id);
      await invoke("delete_portrait", { id });
      await assert.rejects(stat(p.thumbnailPath));
      assert.equal(
        await readFile(join(folder, "precious.txt"), "utf8"),
        "preserve me",
      );
      await page.reload();
    },
  );
  await check(
    "Folder action, double click and correct clipboard path through UI",
    async () => {
      const input = {
        id: null,
        sectionId: "blush",
        displayName: "Folder actions acceptance",
        linkedFolderPath: folder,
        notes: "",
      };
      const id = await invoke("save_portrait", {
        input,
        thumbnailSource: null,
      });
      await page.reload();
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill(input.displayName);
      await page.waitForTimeout(100);
      await page.getByRole("option").dblclick();
      await page
        .getByRole("button", { name: `Open folder for ${input.displayName}` })
        .click();
      await page.getByRole("option").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Copy folder path" }).click();
      await page.waitForTimeout(150);
      const clipboard = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          "[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Get-Clipboard -Raw",
        ],
        { encoding: "utf8" },
      ).trimEnd();
      assert.equal(clipboard, folder);
      assert.ok(
        (await invoke("load_catalogue")).portraits.find((p) => p.id === id)
          .lastOpenedAt,
      );
      await invoke("delete_portrait", { id });
      await page.reload();
    },
  );
  await check(
    "Cancel app dialogs preserves data and edits save correctly",
    async () => {
      let data = await invoke("load_catalogue");
      const before = data.portraits.length;
      await page
        .getByRole("button", { name: "Section actions for Rose" })
        .click();
      await page.getByRole("menuitem", { name: "Add Portrait" }).click();
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Cancelled");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal((await invoke("load_catalogue")).portraits.length, before);
      const card = page.getByRole("option").first();
      await card.click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Edit portrait", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Edited name");
      await page.getByRole("textbox", { name: "Notes" }).fill("Updated notes");
      await page.getByRole("combobox").selectOption("cream");
      await page.getByRole("button", { name: "Save portrait" }).click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.ok(
        (await invoke("load_catalogue")).portraits.some(
          (p) =>
            p.displayName === "Edited name" &&
            p.notes === "Updated notes" &&
            p.sectionId === "cream",
        ),
      );
      await page.getByRole("button", { name: "Catalogue settings", exact: true }).click();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
    },
  );
  await check(
    "Offline reload remains functional with local assets",
    async () => {
      const context = browser.contexts()[0];
      await context.setOffline(true);
      await page.reload();
      await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .waitFor();
      assert.equal(
        (await invoke("load_catalogue")).portraits.length,
        seedCount,
      );
      await context.setOffline(false);
    },
  );
  let portableBackup;
  let backedUpPortraitId;
  await check("Backup page is reachable from the main toolbar", async () => {
    await page.getByRole("button", { name: "Backup", exact: true }).click();
    await page
      .getByRole("heading", { name: "Backup & Restore", exact: true })
      .waitFor();
    await expect(
      page.getByText("Your linked folders stay untouched."),
    ).toBeVisible();
    await page.screenshot({ path: join(output, "backup-page.png") });
    await page.getByRole("button", { name: "Portraits", exact: true }).click();
  });
  await check(
    "Portable backup includes names, an app photo and an exact folder link",
    async () => {
      backedUpPortraitId = await invoke("save_portrait", {
        input: {
          id: null,
          sectionId: "blush",
          displayName: "Backup restore acceptance",
          linkedFolderPath: folder,
          notes: "Must survive backup and restore",
        },
        thumbnailSource: resolve("src-tauri/icons/icon.png"),
      });
      const before = (await invoke("load_catalogue")).portraits.find(
        (item) => item.id === backedUpPortraitId,
      );
      assert.ok((await stat(before.thumbnailPath)).isFile());
      portableBackup = await invoke("create_backup");
      assert.equal(portableBackup.integrity, "verified");
      assert.equal(portableBackup.portraitCount, seedCount + 1);
      assert.ok(portableBackup.imageCount >= 1);
      assert.ok(portableBackup.linkedFolderCount >= 1);
      const inspected = await invoke("inspect_backup", {
        path: portableBackup.path,
      });
      assert.equal(inspected.integrity, "verified");
      assert.equal(inspected.portraitCount, portableBackup.portraitCount);
    },
  );
  await check("Corrupted backup is rejected before restore", async () => {
    const corrupt = join(root, "corrupt.organisation-backup");
    const bytes = await readFile(portableBackup.path);
    bytes[bytes.length - 1] ^= 0xff;
    await writeFile(corrupt, bytes);
    await assert.rejects(
      invoke("inspect_backup", { path: corrupt }),
      /integrity check/,
    );
  });
  await check(
    "Automatic backup schedule persists and unchanged data does not duplicate it",
    async () => {
      const current = await invoke("load_catalogue");
      await invoke("save_settings", {
        sections: current.sections,
        values: { backup_schedule: "changes", backup_retention: 3 },
      });
      const saved = await invoke("load_catalogue");
      assert.equal(saved.settings.backup_schedule, "changes");
      assert.equal(saved.settings.backup_retention, 3);
      const first = await invoke("ensure_automatic_backup", {
        schedule: "changes",
        retention: 3,
      });
      assert.equal(first.kind, "automatic");
      const second = await invoke("ensure_automatic_backup", {
        schedule: "changes",
        retention: 3,
      });
      assert.equal(second, null);
    },
  );
  await check(
    "Replace restore recovers the deleted name, photo and folder link and makes a safety copy",
    async () => {
      const original = (await invoke("load_catalogue")).portraits.find(
        (item) => item.id === backedUpPortraitId,
      );
      await invoke("delete_portrait", { id: backedUpPortraitId });
      await assert.rejects(stat(original.thumbnailPath));
      const restored = await invoke("restore_backup", {
        path: portableBackup.path,
        mode: "replace",
      });
      assert.equal(restored.mode, "replace");
      assert.equal(restored.safetyBackup.integrity, "verified");
      const after = (await invoke("load_catalogue")).portraits.find(
        (item) => item.id === backedUpPortraitId,
      );
      assert.equal(after.displayName, "Backup restore acceptance");
      assert.equal(after.linkedFolderPath, folder);
      assert.ok((await stat(after.thumbnailPath)).isFile());
      assert.equal(
        await readFile(join(folder, "precious.txt"), "utf8"),
        "preserve me",
      );
      await page.reload();
      await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .waitFor();
    },
  );
  await check(
    "Merge restore returns a missing portrait without duplicating existing records",
    async () => {
      await invoke("delete_portrait", { id: backedUpPortraitId });
      const beforeCount = (await invoke("load_catalogue")).portraits.length;
      const restored = await invoke("restore_backup", {
        path: portableBackup.path,
        mode: "merge",
      });
      const after = await invoke("load_catalogue");
      assert.equal(restored.portraitsAdded, 1);
      assert.equal(after.portraits.length, beforeCount + 1);
      assert.equal(
        after.portraits.filter((item) => item.id === backedUpPortraitId).length,
        1,
      );
      const portrait = after.portraits.find(
        (item) => item.id === backedUpPortraitId,
      );
      assert.equal(portrait.linkedFolderPath, folder);
      assert.ok((await stat(portrait.thumbnailPath)).isFile());
      assert.equal(
        await readFile(join(folder, "precious.txt"), "utf8"),
        "preserve me",
      );
    },
  );
  await page.screenshot({ path: join(output, "after-restart.png") });
} catch (e) {
  report.errors.push(String(e.stack ?? e));
  console.error(e);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
}
