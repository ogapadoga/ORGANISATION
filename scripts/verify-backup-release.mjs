import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile, writeFile, stat } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const executable = resolve("src-tauri/target/release/organisation.exe");
const database = join(
  process.env.LOCALAPPDATA,
  "com.local.organisation",
  "catalogue.sqlite3",
);
const tables = [
  "sections",
  "portraits",
  "settings",
  "portrait_crops",
  "board_items",
  "tags",
  "portrait_tags",
  "tag_theme_presets",
];
function catalogueDigest() {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const available = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    const contents = tables
      .filter((table) => available.has(table))
      .map((table) => {
        const rows = db.prepare(`SELECT * FROM ${table}`).all();
        rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        return [table, rows];
      });
    return createHash("sha256").update(JSON.stringify(contents)).digest("hex");
  } finally {
    db.close();
  }
}
function catalogueInfo() {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return {
      portraits: db.prepare("SELECT COUNT(*) AS count FROM portraits").get()
        .count,
      referencedAppPhotos: db
        .prepare(
          `SELECT COUNT(DISTINCT path) AS count FROM (
             SELECT thumbnail_path AS path FROM portraits WHERE thumbnail_path IS NOT NULL
             UNION ALL
             SELECT source_path AS path FROM portrait_crops WHERE source_path IS NOT NULL
             UNION ALL
             SELECT thumbnail_path AS path FROM board_items WHERE thumbnail_path IS NOT NULL
           )`,
        )
        .get().count,
    };
  } finally {
    db.close();
  }
}
const initial = catalogueInfo();
const report = {
  status: "PENDING",
  executable,
  database,
  catalogueBeforeSha256: catalogueDigest(),
  ...initial,
};
let child;
let browser;
let invoke;
let created;
try {
  const startedAt = Math.floor(Date.now() / 1000);
  report.executableSha256 = createHash("sha256")
    .update(await readFile(executable))
    .digest("hex");
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-port=9341 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost, EXCLUDE localhost"',
    },
  });
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch("http://127.0.0.1:9341/json/version")).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9341");
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 20000 });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  invoke = (command, args = {}) =>
    page.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  const catalogue = await invoke("load_catalogue");
  assert.equal(catalogue.portraits.length, initial.portraits);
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
    catalogue.portraits
      .filter((portrait) => portrait.thumbnailPath)
      .map((portrait) => portrait.thumbnailPath),
  );
  assert.equal(decoded.length, initial.portraits);
  assert.ok(decoded.every(Boolean));
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await page
    .getByRole("heading", { name: "Backup & Restore", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "+ Create backup" }).click();
  await expect(page.getByText("Backup created and verified.")).toBeVisible({
    timeout: 30000,
  });
  const backups = await invoke("list_backups");
  created = backups.find(
    (item) => item.kind === "manual" && item.createdAt >= startedAt,
  );
  assert.ok(created, "The release did not create a new managed backup");
  assert.equal(created.portraitCount, initial.portraits);
  assert.equal(created.imageCount, initial.referencedAppPhotos);
  assert.equal(created.missingManagedFiles, 0);
  assert.ok((await stat(created.path)).isFile());
  const inspected = await invoke("inspect_backup", { path: created.path });
  assert.equal(inspected.integrity, "verified");
  await page.getByRole("button", { name: "Preview / Restore" }).first().click();
  const preview = page.getByRole("dialog", { name: "Restore preview" });
  await expect(preview.getByText("Integrity verified")).toBeVisible();
  await expect(preview.getByText("100", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: "evidence/backup-release.png" });
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  report.backup = inspected;
  report.offlineImagesDecoded = decoded.length;
  report.catalogueAfterSha256 = catalogueDigest();
  assert.equal(report.catalogueAfterSha256, report.catalogueBeforeSha256);
  report.catalogueUnchanged = true;
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  if (created && invoke) {
    try {
      await invoke("delete_backup", { id: created.id });
      report.failedAttemptBackupRemoved = true;
    } catch (cleanupError) {
      report.cleanupError = String(cleanupError);
    }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && !child.killed) {
    const closed = new Promise((done) => child.once("exit", done));
    child.kill();
    await closed;
  }
  await writeFile(
    "evidence/backup-release.json",
    JSON.stringify(report, null, 2),
  );
}
console.log(JSON.stringify(report, null, 2));
