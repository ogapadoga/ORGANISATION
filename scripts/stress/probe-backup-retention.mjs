import { copyFile, open, unlink, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { project, base, directory, atomic, scoped, sleep } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";
import { backup } from "./advanced.mjs";

const root = await directory(
  join(base, `backup-retention-probe-${Date.now()}`),
);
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
    port: 29192,
    session,
    count: () => {},
    update: () => {},
    event: (type, data) => events.push({ type, ...data }),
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
  const fingerprint = await driver.fingerprint();
  let first;
  for (let i = 0; i < 7; i++) {
    await backup(driver);
    const list = await driver.call("list_backups");
    if (i === 0) first = list[0];
    assert.equal(list.length, Math.min(i + 1, 5));
    for (const item of list) {
      scoped(dataRoot, item.path);
      assert.ok((await stat(item.path)).size > 0);
      assert.equal(
        (await driver.call("inspect_backup", { path: item.path }, 90000))
          .portraitCount,
        1000,
      );
    }
    assert.equal(await driver.fingerprint(), fingerprint);
    // Archive created_at is in seconds; make the oldest fixture unambiguous.
    if (i < 6) await sleep(1100);
  }
  await assert.rejects(stat(first.path), { code: "ENOENT" });
  const remaining = await driver.call("list_backups");
  await driver.stop();
  const checked = integrity(dataRoot);
  driver = make("restarted");
  await driver.start(false);
  assert.equal(await driver.fingerprint(), fingerprint);
  assert.deepEqual(
    (await driver.call("list_backups")).map((b) => b.id),
    remaining.map((b) => b.id),
  );
  await driver.stop();
  integrity(dataRoot);
  const result = {
    status: "PASS",
    created: 7,
    retained: 5,
    oldestRemoved: true,
    restartPreserved: true,
    portraits: checked.portraits,
    root,
  };
  await atomic(join(root, "result.json"), result);
  console.log(JSON.stringify(result));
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
