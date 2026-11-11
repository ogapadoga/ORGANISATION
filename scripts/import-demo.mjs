import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import assert from "node:assert/strict";

// An explicit one-time, offline import. No seed logic is added to application startup.
const running = Number(
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "@(Get-Process organisation -ErrorAction SilentlyContinue).Count",
    ],
    { encoding: "utf8" },
  ).trim(),
);
if (running)
  throw new Error("Close ORGANISATION before importing the demo collection.");
const manifest = JSON.parse(
  await readFile(resolve("demo/manifest.json"), "utf8"),
);
assert.equal(manifest.length, 100);
assert.equal(new Set(manifest.map((p) => p.key)).size, 100);
assert.equal(new Set(manifest.map((p) => p.displayName)).size, 100);
for (const item of manifest)
  assert.ok((await stat(resolve("demo", item.thumbnail))).isFile());
const dataRoot = join(process.env.LOCALAPPDATA, "com.local.organisation");
const backupRoot = join(dataRoot, "backups");
await mkdir(backupRoot, { recursive: true });
const backupPath = join(backupRoot, `before-demo-${Date.now()}.sqlite3`);
const db = new DatabaseSync(join(dataRoot, "catalogue.sqlite3"));
try {
  await backup(db, backupPath);
} finally {
  db.close();
}
const child = spawn(resolve("src-tauri/target/release/organisation.exe"), [], {
  windowsHide: true,
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9339",
  },
  stdio: "ignore",
});
let browser;
const report = { status: "PENDING", backup: backupPath, added: 0, skipped: 0 };
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9339/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9339");
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 15000 });
  // Import and rendering work with networking disabled. All sources are project-local JPEGs.
  await context.setOffline(true);
  const invoke = (command, args = {}) =>
    page.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  const before = await invoke("load_catalogue");
  report.before = before.portraits.length;
  const markers = new Set(before.portraits.map((p) => p.notes));
  for (const item of manifest) {
    const notes = `Demo portrait placeholder. Fictional name; not the identity of the person pictured. [${item.key}]`;
    if (markers.has(notes)) {
      report.skipped++;
      continue;
    }
    await invoke("save_portrait", {
      input: {
        id: null,
        displayName: item.displayName,
        sectionId: item.sectionId,
        linkedFolderPath: null,
        notes,
      },
      thumbnailSource: resolve("demo", item.thumbnail),
    });
    report.added++;
  }
  const after = await invoke("load_catalogue");
  report.after = after.portraits.length;
  assert.equal(after.portraits.length, before.portraits.length + report.added);
  assert.deepEqual(after.sections, before.sections);
  assert.deepEqual(after.settings, before.settings);
  for (const original of before.portraits)
    assert.deepEqual(
      after.portraits.find((p) => p.id === original.id),
      original,
    );
  const demos = after.portraits.filter((p) =>
    manifest.some((m) => p.notes.endsWith(`[${m.key}]`)),
  );
  assert.equal(demos.length, 100);
  assert.ok(demos.every((p) => p.thumbnailPath && !p.linkedFolderPath));
  report.sections = Object.fromEntries(
    after.sections.map((s) => [
      s.name,
      demos.filter((p) => p.sectionId === s.id).length,
    ]),
  );
  for (const p of demos) assert.ok((await stat(p.thumbnailPath)).isFile());
  if (process.argv.includes("--compact")) {
    await invoke("save_settings", {
      sections: [],
      values: { portrait_size: 72 },
    });
    report.portraitSize = { before: before.settings.portrait_size, after: 72 };
  }
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await page
    .getByRole("textbox", { name: "Search portraits" })
    .fill("organisation-demo-v1");
  const seen = new Set();
  for (const region of await page.getByRole("region").all()) {
    const scroll = region.locator(".section-scroll");
    const height = await scroll.evaluate((el) => el.scrollHeight);
    for (let top = 0; top < height; top += 350) {
      await scroll.evaluate((el, top) => {
        el.scrollTop = top;
      }, top);
      await page.waitForTimeout(100);
      for (const card of await region.getByRole("option").all()) {
        const img = card.locator("img");
        await expect(img).toBeAttached();
        await expect
          .poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0))
          .toBeTruthy();
        seen.add(await card.getAttribute("aria-label"));
      }
    }
    await scroll.evaluate((el) => {
      el.scrollTop = 0;
    });
  }
  // A previously focused view legitimately exposes only that section; all 100 file paths were checked above.
  report.visibleThumbnailsVerified = seen.size;
  if (before.settings.last_view_mode !== "focus") assert.equal(seen.size, 100);
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: resolve("evidence/demo-100.png") });
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  assert.equal(
    (await invoke("load_catalogue")).portraits.length,
    after.portraits.length,
  );
  report.status = "PASS";
  report.offline = true;
  console.log(JSON.stringify(report, null, 2));
} catch (e) {
  report.status = "FAIL";
  report.error = String(e.stack ?? e);
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child.exitCode === null && !child.killed) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    resolve("evidence/demo-import.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
