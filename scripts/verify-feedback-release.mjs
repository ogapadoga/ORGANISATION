import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const executable = resolve("src-tauri/target/release/organisation.exe");
const dataRoot = join(process.env.LOCALAPPDATA, "com.local.organisation");
const database = join(dataRoot, "catalogue.sqlite3");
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
function snapshot() {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const contents = tables.map((table) => {
      const rows = db.prepare(`SELECT * FROM ${table}`).all();
      rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      return [table, rows];
    });
    const version = db.prepare("PRAGMA user_version").get().user_version;
    return {
      digest: createHash("sha256")
        .update(JSON.stringify(contents))
        .digest("hex"),
      version,
      feedback:
        version >= 5
          ? db.prepare("SELECT * FROM feedback_notes ORDER BY id").all()
          : [],
      portraits: db.prepare("SELECT COUNT(*) AS count FROM portraits").get()
        .count,
    };
  } finally {
    db.close();
  }
}
const before = snapshot();
const report = { status: "PENDING", executable, database, before };
let child, browser;
try {
  report.executableSha256 = createHash("sha256")
    .update(await readFile(executable))
    .digest("hex");
  report.installerSha256 = createHash("sha256")
    .update(
      await readFile(
        resolve(
          "src-tauri/target/release/bundle/nsis/ORGANISATION_0.1.0_x64-setup.exe",
        ),
      ),
    )
    .digest("hex");
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-port=9346 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost, EXCLUDE localhost"',
    },
  });
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch("http://127.0.0.1:9346/json/version")).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9346");
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  const invoke = (command, args = {}) =>
    page.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  const catalogue = await invoke("load_catalogue");
  assert.equal(catalogue.portraits.length, before.portraits);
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
      .filter((p) => p.thumbnailPath)
      .map((p) => p.thumbnailPath),
  );
  assert.equal(decoded.length, before.portraits);
  assert.ok(decoded.every(Boolean));
  report.offlinePhotosDecoded = decoded.length;
  await page.getByRole("button", { name: /Feedback notes/ }).click();
  await expect(
    page.getByRole("heading", { name: "Feedback", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(6);
  for (const tab of await page.getByRole("tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
  }
  await page.getByRole("tab", { name: /All/ }).click();
  assert.equal((await invoke("load_feedback")).length, before.feedback.length);
  await page.screenshot({ path: "evidence/feedback-release.png" });
  await page
    .getByRole("button", { name: "Backup & Restore", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Backup & Restore", exact: true }),
  ).toBeVisible();
  const backups = await invoke("list_backups");
  const oldBackup =
    backups.find(
      (b) => b.id === "manual-1790852863-96d55dfc4205438f9d700fe4cd209e34",
    ) ?? backups.find((b) => b.kind === "manual");
  assert.ok(oldBackup);
  const inspected = await invoke("inspect_backup", { path: oldBackup.path });
  assert.equal(inspected.integrity, "verified");
  report.existingBackupVerified = inspected;
  report.after = snapshot();
  assert.equal(report.after.version, 5);
  assert.equal(report.after.digest, before.digest);
  assert.deepEqual(report.after.feedback, before.feedback);
  report.migrationBackups = (await readdir(dataRoot)).filter((name) =>
    name.includes("backup-v4-feedback"),
  );
  if (before.version === 4) assert.ok(report.migrationBackups.length);
  assert.deepEqual(errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child?.exitCode === null) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/feedback-release.json",
    JSON.stringify(report, null, 2),
  );
}
console.log(JSON.stringify(report, null, 2));
