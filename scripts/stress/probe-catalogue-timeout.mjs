import assert from "node:assert/strict";
import {
  copyFile,
  cp,
  lstat,
  open,
  readdir,
  unlink,
  readFile,
  utimes,
} from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import {
  atomic,
  base,
  directory,
  hash,
  load,
  project,
  scoped,
  requireCapturedBuild,
} from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";
import { tools } from "./advanced.mjs";

// Diagnostic replay only: clone an explicitly marked failed synthetic run.
// Both the native IPC deadline and sampler deadline remain unchanged.
const source = resolve(process.argv[2] ?? "");
scoped(base, source);
const original = await load(join(source, "manifest.json"));
const failed = await load(join(source, "status.json"));
assert.equal(failed.status, "FAILED");
assert.equal(failed.runId, original.id);
const marker = await load(join(original.dataRoot, ".stress-isolation.json"));
assert.equal(marker.runId, original.id);
assert.equal(marker.purpose, "organisation-stress-test");
const selectedBinary = process.argv.includes("--binary")
  ? resolve(process.argv[process.argv.indexOf("--binary") + 1])
  : original.binary;
await requireCapturedBuild(selectedBinary);
const selectedHash = hash(await readFile(selectedBinary));
const ageMedia = process.argv.includes("--age-media");
const root = await directory(
  join(base, `catalogue-timeout-probe-${Date.now()}`),
);
const dataRoot = await directory(join(root, "catalogue"));
const binary = join(
  await directory(join(root, "bin")),
  "organisation-stress.exe",
);
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const log = createWriteStream(join(root, "events.jsonl"));
const event = (type, data = {}) =>
  log.write(
    JSON.stringify({ at: new Date().toISOString(), type, ...data }) + "\n",
  );
const execute = promisify(execFile);
let driver;
let result = { status: "PENDING", root, source, qualificationCreditSeconds: 0 };
let sampling;
let samplingStopped = false;
let ownedIdentity;
const launchNotBefore = Date.now();
const timings = [],
  samples = [];
async function noLinks(folder) {
  for (const name of await readdir(folder)) {
    const child = join(folder, name),
      info = await lstat(child);
    assert.ok(!info.isSymbolicLink(), "Disposable replay cannot copy links");
    if (info.isDirectory()) await noLinks(child);
  }
}
async function sample() {
  const started = performance.now();
  try {
    const output = await execute(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        join(project, "scripts/stress/metrics.ps1"),
        "-TestProcessId",
        String(driver.child.pid),
      ],
      { windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 },
    );
    const row = JSON.parse(output.stdout);
    samples.push({
      at: new Date().toISOString(),
      elapsedMs: performance.now() - started,
      status: "PASS",
      row,
      stderr: output.stderr,
    });
  } catch (error) {
    samples.push({
      at: new Date().toISOString(),
      elapsedMs: performance.now() - started,
      status: "FAIL",
      code: error.code,
      signal: error.signal,
      killed: error.killed,
      stdout: error.stdout,
      stderr: error.stderr,
      message: error.message,
    });
  }
}
async function auditOwnedProcess() {
  const pid = driver.child.pid;
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  const output = await execute(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process -OperationTimeoutSec 3 -Filter 'ProcessId = ${pid}' | Select-Object ProcessId,ParentProcessId,ExecutablePath,@{Name='CreatedUtc';Expression={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress`,
    ],
    { windowsHide: true, timeout: 10000 },
  );
  const identity = JSON.parse(output.stdout);
  assert.equal(identity.ProcessId, pid);
  assert.equal(identity.ParentProcessId, process.pid);
  assert.equal(identity.ExecutablePath.toLowerCase(), binary.toLowerCase());
  assert.ok(Date.parse(identity.CreatedUtc) >= launchNotBefore - 1000);
  if (ownedIdentity)
    assert.equal(identity.CreatedUtc, ownedIdentity.CreatedUtc);
  ownedIdentity = identity;
  event("owned-process-audit", identity);
  await atomic(join(root, "owned-process.json"), identity);
}
try {
  await copyFile(selectedBinary, binary);
  assert.equal(hash(await readFile(binary)), selectedHash);
  for (const name of [
    "catalogue.sqlite3",
    "catalogue.sqlite3-wal",
    "catalogue.sqlite3-shm",
  ]) {
    try {
      await copyFile(join(original.dataRoot, name), join(dataRoot, name));
    } catch (error) {
      if (name === "catalogue.sqlite3" || error.code !== "ENOENT") throw error;
    }
  }
  for (const name of ["thumbnails", "synthetic-images", "Linked sentinel Ω"]) {
    const from = join(original.dataRoot, name);
    await noLinks(from);
    const to = await directory(join(dataRoot, name));
    const pending = await readdir(from);
    let next = 0;
    // Bounded parallel preparation of independent synthetic files only.
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        while (next < pending.length) {
          const item = pending[next++];
          await cp(join(from, item), join(to, item), {
            recursive: true,
            errorOnExist: true,
            force: false,
          });
          if (ageMedia && name === "thumbnails") {
            const old = new Date(Date.now() - 172800000);
            await utimes(join(to, item), old, old);
          }
        }
      }),
    );
    event("fixture-copied", { name, entries: pending.length });
  }
  const db = new DatabaseSync(join(dataRoot, "catalogue.sqlite3"));
  const quote = (name) => '"' + name.replaceAll('"', '""') + '"';
  const replacements = [
    [original.dataRoot, dataRoot],
    [original.dataRoot.replaceAll("\\", "/"), dataRoot.replaceAll("\\", "/")],
    [
      JSON.stringify(original.dataRoot).slice(1, -1),
      JSON.stringify(dataRoot).slice(1, -1),
    ],
  ];
  try {
    // Remap only the clone's synthetic paths; the original remains read-only.
    for (const { name } of db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()) {
      for (const column of db
        .prepare(`PRAGMA table_info(${quote(name)})`)
        .all()) {
        for (const [before, after] of replacements)
          db.prepare(
            `UPDATE ${quote(name)} SET ${quote(column.name)}=replace(${quote(column.name)},?,?) WHERE typeof(${quote(column.name)})='text' AND instr(${quote(column.name)},?)>0`,
          ).run(before, after, before);
      }
    }
    assert.equal(
      db.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM portraits").get().n,
      1000,
    );
  } finally {
    db.close();
  }
  await atomic(join(dataRoot, ".stress-isolation.json"), {
    purpose: "organisation-stress-test",
    applicationIdentity: "com.local.organisation.stresstest",
    runId: randomUUID(),
  });
  const port = 29194;
  let inUse = false;
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(1000),
    });
    inUse = true;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  assert.equal(inUse, false, "Diagnostic port must be unused before launch");
  driver = new Workload({
    root,
    dataRoot,
    binary,
    port,
    session: "cloned-failure",
    count: () => {},
    update: (data) => event("identity", data),
    event,
  });
  const originalStop = driver.stop.bind(driver);
  driver.stop = async (force = false) => {
    if (driver.child?.exitCode === null && driver.child.signalCode === null)
      await auditOwnedProcess();
    return originalStop(force);
  };
  const originalCall = driver.call.bind(driver);
  driver.call = async (command, args, timeout) => {
    const started = performance.now();
    try {
      const value = await originalCall(command, args, timeout);
      timings.push({
        command,
        ms: performance.now() - started,
        status: "PASS",
      });
      return value;
    } catch (error) {
      timings.push({
        command,
        ms: performance.now() - started,
        status: "FAIL",
        error: String(error),
      });
      throw error;
    }
  };
  await driver.start(false);
  await auditOwnedProcess();
  sampling = (async () => {
    for (let n = 0; n < 6 && !samplingStopped; n++) {
      await sample();
      if (!samplingStopped) await new Promise((done) => setTimeout(done, 2000));
    }
  })();
  for (let n = 0; n < 5; n++)
    assert.equal((await driver.snapshot()).portraits.length, 1000);
  for (const round of [530, 531, 532])
    await driver.phase("studio-tools-replay", () => tools(driver, round));
  for (let n = 0; n < 5; n++)
    assert.equal((await driver.snapshot()).portraits.length, 1000);
  await driver.page.screenshot({ path: join(root, "replay.png") });
  samplingStopped = true;
  await sampling;
  assert.ok(
    samples.length > 0 &&
      samples.every(
        (sample) => sample.status === "PASS" && sample.row.SampleComplete,
      ),
    "All diagnostic sampler commands must complete while the owned process is alive",
  );
  await driver.stop();
  const checked = integrity(dataRoot);
  result = {
    ...result,
    status: "PASS",
    studioReplays: 3,
    portraitCount: 1000,
    integrity: checked,
    binarySHA256: selectedHash,
    artificiallyAgedSyntheticMedia: ageMedia,
  };
} catch (error) {
  await driver?.capture(error);
  result = { ...result, status: "FAIL", error: String(error.stack ?? error) };
  process.exitCode = 1;
} finally {
  samplingStopped = true;
  await sampling;
  if (driver?.child?.exitCode === null && driver.child.signalCode === null) {
    try {
      await driver.stop(true);
    } catch (error) {
      result = {
        ...result,
        status: "FAIL",
        cleanupError: String(error),
        ownedIdentity,
      };
      process.exitCode = 1;
    }
  }
  await atomic(join(root, "result.json"), {
    ...result,
    finishedAt: new Date().toISOString(),
    timings,
    samples,
  });
  await new Promise((done) => log.end(done));
  if (
    !driver?.child ||
    driver.child.exitCode !== null ||
    driver.child.signalCode !== null
  )
    await unlink(join(base, "controller.lock"));
  else
    await atomic(join(root, "ATTENTION.json"), {
      reason: "Cleanup could not verify the live owned process; lock preserved",
      ownedIdentity,
    });
  console.log(
    JSON.stringify({
      ...result,
      timings: timings.length,
      samplingFailures: samples.filter((x) => x.status === "FAIL").length,
    }),
  );
}
