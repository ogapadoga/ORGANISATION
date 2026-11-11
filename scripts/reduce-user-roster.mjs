// Use --fixture for isolated validation. --apply runs via Explorer against the
// real user catalogue, using the app's verified backup and undoable Trash API.
import { chromium } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  realpath,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const fixture = process.argv.includes("--fixture");
assert.ok(
  fixture || process.argv.includes("--apply"),
  "Use --fixture or --apply",
);
const root = fixture
  ? resolve(`test-data/reduce-30-${Date.now()}`)
  : join(process.env.LOCALAPPDATA, "com.local.organisation");
const port = 9444,
  report = { status: "PENDING", fixture, root },
  reportPath = resolve(
    `evidence/reduce-roster-30${fixture ? "-test" : ""}.json`,
  );
let child, browser, page;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function media() {
  const values = {};
  for (const entry of await readdir(join(root, "thumbnails"), {
    withFileTypes: true,
  })) {
    assert.ok(!entry.isSymbolicLink());
    if (entry.isFile())
      values[entry.name] = digest(
        await readFile(join(root, "thumbnails", entry.name)),
      );
  }
  return values;
}
function inspect() {
  const path = join(root, "catalogue.sqlite3"),
    db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      schema: db.prepare("PRAGMA user_version").get().user_version,
      counts: db
        .prepare(
          "SELECT section_id,COUNT(*) AS count FROM portraits GROUP BY section_id",
        )
        .all(),
      integrity: Object.values(db.prepare("PRAGMA quick_check").get())[0],
      foreignKeys: db.prepare("PRAGMA foreign_key_check").all(),
    };
  } finally {
    db.close();
  }
}
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const counts = (s) =>
  Object.fromEntries(
    s.sections.map((section) => [
      section.id,
      s.portraits.filter((p) => p.sectionId === section.id).length,
    ]),
  );
async function snapshot() {
  return invoke("load_catalogue");
}
function plan(s) {
  const keep = [],
    remove = [];
  assert.deepEqual(
    new Set(s.sections.map((s) => s.id)),
    new Set(["blush", "powder", "cream"]),
  );
  for (const section of s.sections) {
    const rows = s.portraits
      .filter((p) => p.sectionId === section.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    assert.ok(rows.length >= 30);
    keep.push(...rows.slice(0, 30));
    remove.push(...rows.slice(30));
  }
  return { keep, remove };
}
try {
  await mkdir("evidence", { recursive: true });
  if (fixture) await mkdir(root, { recursive: true });
  else {
    const actual = await realpath(join(root, "catalogue.sqlite3"));
    assert.ok(
      !actual.toLowerCase().includes("\\packages\\"),
      "Refusing redirected AppData",
    );
    report.resolvedDatabase = actual;
    const preview = JSON.parse(
      await readFile("evidence/reduce-roster-30-preview.json", "utf8"),
    );
    assert.equal(preview.status, "INSPECTED");
    const state = inspect();
    assert.equal(state.schema, 6);
    assert.equal(state.integrity, "ok");
    assert.deepEqual(state.foreignKeys, []);
    assert.deepEqual(
      Object.fromEntries(state.counts.map((r) => [r.section_id, r.count])),
      Object.fromEntries(preview.sections.map((s) => [s.id, s.count])),
      "Catalogue changed since preview",
    );
    const running = execFileSync("tasklist.exe", ["/FO", "CSV", "/NH"], {
      encoding: "utf8",
      windowsHide: true,
    });
    assert.ok(
      !/^"organisation[^"\r\n]*\.exe"/im.test(running),
      "Close ORGANISATION before changing its catalogue",
    );
  }
  const environment = {
    ...process.env,
    ORGANISATION_DATA_DIR: root,
    WEBVIEW2_USER_DATA_FOLDER: join(
      root,
      fixture ? "webview" : "roster-reduction-webview",
    ),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  };
  delete environment.ORGANISATION_SEED;
  if (fixture) environment.ORGANISATION_SEED = "1000";
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: environment,
  });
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
  await page
    .getByRole("button", { name: "Catalogue tools", exact: true })
    .waitFor();
  const before = await snapshot(),
    selection = plan(before);
  report.before = counts(before);
  report.keepIds = selection.keep.map((p) => p.id);
  report.removedIds = selection.remove.map((p) => p.id);
  report.removedCount = selection.remove.length;
  if (!fixture)
    for (const p of selection.remove)
      assert.ok(
        !p.linkedFolderPath &&
          /^(?:unnamed|dummy(?:\s+\w+)?|portrait)\s+\d+$/i.test(p.displayName),
        "An extra card was customised after preview; stop for review",
      );
  const photos = await media();
  report.managedPhotoFiles = Object.keys(photos).length;
  report.backup = await invoke("create_backup");
  assert.equal(report.backup.integrity, "verified");
  assert.equal(report.backup.portraitCount, before.portraits.length);
  await invoke("inspect_backup", { path: report.backup.path });
  assert.deepEqual(
    (await snapshot()).portraits,
    before.portraits,
    "Catalogue changed during backup",
  );
  const action = { kind: "trash", ids: report.removedIds };
  report.message = await invoke("catalogue_tools", { action });
  report.committed = true;
  const after = await snapshot();
  assert.deepEqual(counts(after), { blush: 30, powder: 30, cream: 30 });
  assert.equal(after.portraits.length, 90);
  assert.deepEqual(
    new Set(after.portraits.map((p) => p.id)),
    new Set(report.keepIds),
  );
  for (const p of after.portraits)
    assert.deepEqual(
      p,
      before.portraits.find((old) => old.id === p.id),
    );
  assert.deepEqual(after.sections, before.sections);
  assert.deepEqual(after.workspace.fields, before.workspace.fields);
  assert.deepEqual(after.workspace.views, before.workspace.views);
  const trash = new Set(after.workspace.trash.map((p) => p.id));
  assert.ok(report.removedIds.every((id) => trash.has(id)));
  assert.deepEqual(await media(), photos);
  if (fixture) {
    await invoke("catalogue_tools", { action: { kind: "undo" } });
    assert.deepEqual((await snapshot()).portraits, before.portraits);
    await invoke("catalogue_tools", { action: { kind: "redo" } });
    assert.deepEqual((await snapshot()).portraits, after.portraits);
    report.undoRedoVerified = true;
  }
  const disk = inspect();
  assert.equal(disk.integrity, "ok");
  assert.deepEqual(disk.foreignKeys, []);
  assert.ok(disk.counts.every((r) => r.count === 30));
  report.after = counts(after);
  report.retainedRowsUnchanged = true;
  report.mediaUnchanged = true;
  report.recoveryDays = 30;
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        status: report.status,
        before: report.before,
        after: report.after,
        removedCount: report.removedCount,
        backup: report.backup?.path,
        failure: report.failure,
      },
      null,
      2,
    ),
  );
}
