import { copyFile, open, unlink, writeFile } from "node:fs/promises";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { project, base, directory, atomic } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";

const root = await directory(join(base, `loaded-reuse-probe-${Date.now()}`));
const dataRoot = await directory(join(root, "catalogue")),
  binary = join(await directory(join(root, "bin")), "organisation-stress.exe");
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const events = [];
let driver;
function make(session) {
  return new Workload({
    root,
    dataRoot,
    binary,
    port: 29191,
    session,
    count: () => {},
    update: () => {},
    event: (type, data) => events.push({ type, ...data }),
  });
}
async function delayReads() {
  await driver.page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (url, ...args) => {
      const route = decodeURIComponent(
        new URL(typeof url === "string" ? url : url.url, location.href)
          .pathname,
      );
      if (["/load_project_notes", "/director_load"].includes(route))
        await new Promise((done) => setTimeout(done, 350));
      return original(url, ...args);
    };
  });
}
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
    runId: randomUUID(),
  });
  driver = make("initial");
  await driver.start(true);
  await driver.pasteBurst(1);
  const media = await readdir(join(dataRoot, "thumbnails"));
  let mediaBytes = 0;
  for (const name of media)
    mediaBytes += (await stat(join(dataRoot, "thumbnails", name))).size;
  assert.ok(
    mediaBytes < 10 * 1024 * 1024,
    "Repeating fixtures must stay within their storage projection while retaining pixel dimensions",
  );
  await delayReads();
  await driver.note(1);
  const note = (await driver.call("load_project_notes"))[0];
  await driver.note(2);
  assert.equal(
    (await driver.call("load_project_notes")).length,
    1,
    "A slow read must not create a second note",
  );
  await driver.desk(1);
  const board = (await driver.call("director_load"))[0];
  await driver.desk(2);
  assert.equal(
    (await driver.call("director_load")).length,
    1,
    "A slow read must not create a second board",
  );
  await driver.stop();
  integrity(dataRoot);
  driver = make("restarted");
  await driver.start(false);
  await delayReads();
  await driver.note(3);
  await driver.desk(3);
  const notes = await driver.call("load_project_notes"),
    boards = await driver.call("director_load");
  assert.equal(notes.length, 1);
  assert.equal(notes[0].id, note.id);
  assert.ok(notes[0].body.startsWith("Rapid save 3 Ω"));
  assert.equal(boards.length, 1);
  assert.equal(boards[0].document.id, board.document.id);
  assert.equal(boards[0].document.nodes.length, board.document.nodes.length);
  await driver.stop();
  integrity(dataRoot);
  await atomic(join(root, "result.json"), {
    status: "PASS",
    delayedReadMs: 350,
    remountChecks: 2,
    restartChecks: 1,
    pastedImages: 12,
    initialMediaBytes: mediaBytes,
    noteId: note.id,
    boardId: board.document.id,
  });
  console.log(
    JSON.stringify({
      status: "PASS",
      root,
      notes: 1,
      boards: 1,
      restartPreservedIds: true,
    }),
  );
} catch (error) {
  await driver?.capture(error);
  await atomic(join(root, "result.json"), {
    status: "FAIL",
    error: String(error.stack ?? error),
  });
  throw error;
} finally {
  if (driver?.child?.exitCode === null && driver.child.signalCode === null)
    await driver.stop(true);
  await writeFile(join(root, "events.json"), JSON.stringify(events, null, 2));
  await unlink(join(base, "controller.lock"));
}
