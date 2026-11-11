import { copyFile, open, unlink, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { project, base, directory, atomic } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";
import { regression, suites } from "./regressions.mjs";

const root = await directory(join(base, `board-retention-probe-${Date.now()}`));
const dataRoot = await directory(join(root, "catalogue"));
const binary = join(
  await directory(join(root, "bin")),
  "organisation-stress.exe",
);
const runId = randomUUID();
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const events = [];
let driver;
const make = (session) =>
  new Workload({
    root,
    dataRoot,
    binary,
    port: 29195,
    session,
    count: () => {},
    update: () => {},
    event: (type, data) =>
      events.push({ at: new Date().toISOString(), type, ...data }),
  });
const board = async (id) =>
  (await driver.call("load_boards")).find((row) => row.id === id);
const cover = async (id, path) =>
  assert.equal((await board(id)).thumbnailPath, path);

try {
  await copyFile(
    join(
      project,
      "quality-reports",
      "stress-48h",
      "stress-bin",
      "organisation-stress.exe",
    ),
    binary,
  );
  await atomic(join(dataRoot, ".stress-isolation.json"), {
    purpose: "organisation-stress-test",
    applicationIdentity: "com.local.organisation.stresstest",
    runId,
  });
  driver = make("initial");
  await driver.start(true);
  const fingerprint = await driver.fingerprint();
  const source = join(dataRoot, "synthetic-cover.png");
  const png = await driver.page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 120;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Missing canvas context");
    ctx.fillStyle = "#ccdce8";
    ctx.fillRect(0, 0, 320, 120);
    ctx.fillStyle = "#263c50";
    ctx.font = "24px sans-serif";
    ctx.fillText("Synthetic board cover", 20, 70);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await writeFile(source, Buffer.from(png, "base64"));
  const sourceBytes = await readFile(source);
  const folder = await directory(join(dataRoot, "Linked O'Neil 空间"));
  const sentinel = join(folder, "precious.txt");
  await writeFile(sentinel, "keep");
  const input = {
    id: null,
    sectionId: "boards",
    displayName: "Full retained board name Ω",
    notes: "Retained notes",
    linkedFolderPath: folder,
  };
  const id = await driver.call("save_board", {
    input,
    displayTitle: "Retained board",
    thumbnailSource: source,
  });
  const first = (await board(id)).thumbnailPath;
  const firstBytes = await readFile(first);
  await driver.call("open_folder", { id, kind: "board" });
  await driver.call("open_folder", { id, kind: "board" });
  const captures = (
    await readFile(join(dataRoot, "stress-folder-open.jsonl"), "utf8")
  )
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(captures.length, 2);
  assert.ok(captures.every((row) => row.mode === "captured-no-os-launch"));
  assert.ok((await board(id)).lastOpenedAt);
  const outside = await directory(join(root, "outside-catalogue-fixture"));
  await writeFile(join(outside, "precious.txt"), "outside keep");
  const outsideId = await driver.call("save_board", {
    input: { ...input, linkedFolderPath: outside },
    displayTitle: "Guarded outside folder",
    thumbnailSource: null,
  });
  await assert.rejects(
    driver.call("open_folder", { id: outsideId, kind: "board" }),
    /outside the marked stress catalogue/,
  );
  assert.equal((await board(outsideId)).lastOpenedAt, null);
  assert.equal(
    (await readFile(join(dataRoot, "stress-folder-open.jsonl"), "utf8"))
      .trim()
      .split("\n").length,
    2,
  );
  await driver.call("save_board", {
    input: { ...input, id },
    displayTitle: "Retained board",
    thumbnailSource: source,
  });
  const replacement = (await board(id)).thumbnailPath;
  const replacementBytes = await readFile(replacement);
  assert.notEqual(first, replacement);
  if (process.argv.includes("--legacy-expectation")) {
    await assert.rejects(readFile(first), { code: "ENOENT" });
    throw new Error(
      "The obsolete immediate-delete assertion unexpectedly passed",
    );
  }
  assert.deepEqual(await readFile(first), firstBytes);
  await driver.call("catalogue_tools", { action: { kind: "undo" } });
  await cover(id, first);
  assert.deepEqual(await readFile(replacement), replacementBytes);
  await driver.stop();
  integrity(dataRoot);
  driver = make("undo-restarted");
  await driver.start(false);
  await cover(id, first);
  await driver.call("catalogue_tools", { action: { kind: "redo" } });
  await cover(id, replacement);
  assert.deepEqual(await readFile(first), firstBytes);
  assert.equal(await driver.fingerprint(), fingerprint);
  await driver.click(
    driver.page.getByRole("button", { name: "Boards", exact: true }),
  );
  await driver.page.screenshot({ path: join(root, "board-retention.png") });
  await driver.stop();
  const db = new DatabaseSync(join(dataRoot, "catalogue.sqlite3"));
  try {
    db.exec(
      "UPDATE history_batches SET created_at=datetime('now','-31 days');",
    );
  } finally {
    db.close();
  }
  driver = make("expired-history-restarted");
  await driver.start(false);
  await cover(id, replacement);
  await assert.rejects(readFile(first), { code: "ENOENT" });
  assert.deepEqual(await readFile(replacement), replacementBytes);
  assert.deepEqual(await readFile(source), sourceBytes);
  assert.equal(await readFile(sentinel, "utf8"), "keep");
  assert.equal(
    await readFile(join(outside, "precious.txt"), "utf8"),
    "outside keep",
  );
  assert.equal(await driver.fingerprint(), fingerprint);
  await driver.stop();
  const result = {
    status: "PASS",
    root,
    runId,
    portraits: integrity(dataRoot).portraits,
    capturedFolderRequests: captures.length,
    externalRequestRefused: true,
    osDeliveryCertified: false,
    oldCoverRetainedForUndo: true,
    undoRestartRedoPreserved: true,
    expiredUnreferencedCoverRemoved: true,
    activeCoverAndOriginalsPreserved: true,
  };
  await regression({
    root,
    manifest: { id: runId, binary },
    state: {},
    index: suites.indexOf("boards"),
    event: (type, data) => events.push({ type, ...data }),
    update: () => {},
    count: () => {},
  });
  result.fullBoardsSuite = "PASS";
  await atomic(join(root, "result.json"), result);
  console.log(JSON.stringify(result));
} catch (error) {
  await driver?.capture(error);
  await atomic(join(root, "result.json"), {
    status: "FAIL",
    root,
    error: String(error.stack ?? error),
  });
  throw error;
} finally {
  if (driver?.child?.exitCode === null && driver.child.signalCode === null)
    await driver.stop(true);
  await writeFile(join(root, "events.json"), JSON.stringify(events, null, 2));
  await unlink(join(base, "controller.lock"));
}
