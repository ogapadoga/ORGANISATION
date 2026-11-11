import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const executable = resolve("src-tauri/target/release/organisation.exe");
const installer = resolve(
  "src-tauri/target/release/bundle/nsis/ORGANISATION_0.1.0_x64-setup.exe",
);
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
  "feedback_notes",
];
function digest() {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const contents = tables.map((table) => {
      const rows = db.prepare(`SELECT * FROM ${table}`).all();
      rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      return [table, rows];
    });
    return createHash("sha256").update(JSON.stringify(contents)).digest("hex");
  } finally {
    db.close();
  }
}
const report = {
  status: "PENDING",
  database,
  executable,
  installer,
  before: digest(),
};
let child, browser;
try {
  report.exeSha256 = createHash("sha256")
    .update(await readFile(executable))
    .digest("hex");
  report.installerSha256 = createHash("sha256")
    .update(await readFile(installer))
    .digest("hex");
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-port=9388 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost, EXCLUDE localhost"',
    },
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9388/json/version")).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9388");
  const context = browser.contexts()[0],
    page = context.pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await context.setOffline(true);
  await page.reload();
  const catalogue = await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("load_catalogue"),
  );
  assert.equal(catalogue.portraits.length, 100);
  await expect(
    page.getByRole("button", { name: "+ Import JPGs or PNGs" }),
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
    catalogue.portraits.map((p) => p.thumbnailPath),
  );
  assert.ok(decoded.every(Boolean));
  report.photosDecoded = decoded.length;
  await page.screenshot({ path: "evidence/png-import-release.png" });
  report.after = digest();
  assert.equal(report.after, report.before);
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
    "evidence/png-import-release.json",
    JSON.stringify(report, null, 2),
  );
}
console.log(JSON.stringify(report, null, 2));
