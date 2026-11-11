import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { appendFileSync } from "node:fs";
import {
  copyFile,
  readFile,
  writeFile,
  readdir,
  stat,
  open,
  unlink,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import {
  base,
  project,
  scoped,
  duration,
  directory,
  atomic,
  load,
  hash,
  exists,
  sleep,
  random,
  stageAt,
  qualification,
  stableState,
} from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";
import { regression } from "./regressions.mjs";

const args = process.argv.slice(2),
  resume = args.includes("--resume");
const seconds = duration(args);
const explicit = args.includes("--run-dir")
  ? args[args.indexOf("--run-dir") + 1]
  : null;
const root = scoped(
  base,
  explicit
    ? resolve(explicit)
    : join(base, `run-${new Date().toISOString().replace(/[:.]/g, "-")}`),
);
const statusFile = join(root, "status.json"),
  manifestFile = join(root, "manifest.json");
await directory(root);
const event = (type, data = {}) =>
  appendFileSync(
    join(root, "events.jsonl"),
    JSON.stringify({ at: new Date().toISOString(), type, ...data }) + "\n",
  );
let state, manifest;
if (resume) {
  manifest = await load(manifestFile);
  state = await load(statusFile);
  assert.equal(manifest.root, root);
  assert.equal(manifest.version, 1);
  assert.ok(
    ["FAILED", "INTERRUPTED", "STOPPED"].includes(state.status),
    "Only a reviewed failed/interrupted run can be resumed",
  );
  state.priorFailures ??= [];
  state.priorFailures.push({
    status: state.status,
    failure: state.failure,
    at: state.updatedAt,
  });
  state.attempt++;
  state.failure = null;
  state.status = "STARTING";
  delete state.finishedAt;
} else {
  assert.equal(
    await exists(manifestFile),
    false,
    "Never overwrite another run",
  );
  const config = await load(
    join(project, "src-tauri", "tauri.stress.conf.json"),
  );
  assert.equal(config.identifier, "com.local.organisation.stresstest");
  assert.equal(config.app.windows[0].visible, false);
  const binary = join(root, "bin", "organisation-stress.exe");
  await directory(join(root, "bin"));
  await promisify(execFile)(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      join(project, "scripts", "stress", "build-identity.ps1"),
      "-BinaryPath",
      join(
        project,
        "quality-reports",
        "stress-48h",
        "stress-bin",
        "organisation-stress.exe",
      ),
    ],
    { windowsHide: true, timeout: 10000 },
  );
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
  const now = Date.now();
  const limits = await load(join(project, "scripts", "stress", "limits.json"));
  for (const key of [
    "memoryMiB",
    "fixtureMiB",
    "artifactMiB",
    "minimumFreeMiB",
  ])
    assert.ok(
      Number.isInteger(limits[key]) &&
        limits[key] >= 1024 &&
        limits[key] <= 65536,
      `Invalid safety limit ${key}`,
    );
  manifest = {
    version: 1,
    id: randomUUID(),
    root,
    dataRoot: join(root, "catalogue"),
    binary,
    binarySHA256: hash(await readFile(binary)),
    configSHA256: hash(JSON.stringify(config)),
    startedAt: new Date(now).toISOString(),
    deadline: new Date(now + seconds * 1000).toISOString(),
    requestedSeconds: seconds,
    randomSeed:
      179332 +
      (args.includes("--seed") ? Number(args[args.indexOf("--seed") + 1]) : 0),
    limits: {
      memoryBytes: limits.memoryMiB * 1024 ** 2,
      fixtureBytes: limits.fixtureMiB * 1024 ** 2,
      artifactBytes: limits.artifactMiB * 1024 ** 2,
      minimumFreeBytes: limits.minimumFreeMiB * 1024 ** 2,
    },
    seed: 1000,
    applicationIdentity: config.identifier,
    clipboard: "Private IPC image feed; OS clipboard is not changed",
    build:
      "Optimized stress-test feature; separate identity and marked data root; production code with fixture initialization and captured OS folder dispatch",
    externalApplications:
      "Folder validation/status run natively; OS dispatch is captured in the marked catalogue and never launches Explorer. Requests outside that catalogue are refused. OS delivery is not certified.",
    productionSHA256: hash(await readFile(join(project, "ORGANISATION.exe"))),
  };
  const frozen = await directory(join(root, "harness"));
  manifest.harness = {};
  for (const name of await readdir(join(project, "scripts", "stress"))) {
    if (!/\.(mjs|ps1|json)$/.test(name)) continue;
    const content = await readFile(join(project, "scripts", "stress", name));
    await writeFile(join(frozen, name), content);
    manifest.harness[name] = hash(content);
  }
  manifest.packageLockSHA256 = hash(
    await readFile(join(project, "package-lock.json")),
  );
  await atomic(manifestFile, manifest);
  state = {
    status: "STARTING",
    runId: manifest.id,
    startedAt: manifest.startedAt,
    deadline: manifest.deadline,
    requestedSeconds: seconds,
    attempt: 1,
    priorFailures: [],
    counts: {},
    phases: {},
    sessions: 0,
    controllerPid: process.pid,
    appPid: null,
    phase: "startup",
    longestHeartbeatGapMs: 0,
    failure: null,
    activeMilliseconds: 0,
  };
}
assert.equal(
  hash(await readFile(manifest.binary)),
  manifest.binarySHA256,
  "Stress binary changed; preserve/review the failed run before resuming with a new build",
);
await directory(manifest.dataRoot);
await atomic(join(manifest.dataRoot, ".stress-isolation.json"), {
  purpose: "organisation-stress-test",
  applicationIdentity: manifest.applicationIdentity,
  runId: manifest.id,
});
state.controllerPid = process.pid;
state.activeMilliseconds ??= 0;
const rng = random(state.randomState ?? manifest.randomSeed ?? 179332);
const lockPath = join(base, "controller.lock");
let lockOwned = false;
try {
  const lock = await open(lockPath, "wx");
  try {
    await lock.writeFile(
      JSON.stringify({ pid: process.pid, root, runId: manifest.id }),
    );
  } finally {
    await lock.close();
  }
  lockOwned = true;
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  throw new Error(
    `Another controller lock exists at ${lockPath}; inspect its exact recorded process before starting another driver`,
  );
}
let saving = Promise.resolve(),
  fatal = null,
  active = null,
  stopRequested = false;
let lastHeartbeat = Date.now(),
  resourceBusy = false,
  resourceTimer,
  pulse;
function save() {
  state.updatedAt = new Date().toISOString();
  state.elapsedSeconds = (Date.now() - Date.parse(manifest.startedAt)) / 1000;
  state.activeSeconds = state.activeMilliseconds / 1000;
  state.campaignStage = stageAt(state.activeMilliseconds);
  state.randomState = rng.state;
  const snapshot = structuredClone(state);
  saving = saving
    .then(() => atomic(statusFile, snapshot))
    .catch((error) => {
      fatal = error;
    });
  return saving;
}
function count(name, key = null, n = 1) {
  if (key) state.phases[key] = (state.phases[key] ?? 0) + n;
  else state.counts[name] = (state.counts[name] ?? 0) + n;
}
function update(values) {
  Object.assign(state, values);
}
function addActive(milliseconds) {
  state.activeMilliseconds += milliseconds;
}
process.on("SIGTERM", () => {
  stopRequested = true;
});
process.on("SIGINT", () => {
  stopRequested = true;
});
async function resources(reason = "periodic") {
  if (resourceBusy || !state.appPid) return;
  resourceBusy = true;
  try {
    const result = await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        join(project, "scripts", "stress", "metrics.ps1"),
        "-TestProcessId",
        String(state.appPid),
      ],
      { windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 },
    );
    const sample = {
      at: new Date().toISOString(),
      session: state.sessions,
      ...JSON.parse(result.stdout),
      phase: state.phase,
      cycle: state.counts.cycles ?? 0,
      reason,
      theme: state.visibleTheme ?? null,
    };
    if (active?.verified && active.page && !active.page.isClosed()) {
      let deadline;
      try {
        sample.webview = await Promise.race([
          active.page.evaluate(() => ({
            frames: window.__stressPerf?.frames ?? [],
            longTasks: window.__stressPerf?.longTasks ?? [],
            jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
          })),
          new Promise((_, reject) => {
            deadline = setTimeout(
              () => reject(new Error("Renderer telemetry timed out")),
              5000,
            );
          }),
        ]);
      } catch (error) {
        sample.webview = { unavailable: String(error) };
      } finally {
        clearTimeout(deadline);
      }
    }
    appendFileSync(
      join(root, "resources.jsonl"),
      JSON.stringify(sample) + "\n",
    );
    state.resources = sample;
    if (sample.WorkingBytes > manifest.limits.memoryBytes)
      fatal = new Error(
        "Stress process tree exceeded its 3 GiB working-memory budget",
      );
    if (sample.FreeBytes < manifest.limits.minimumFreeBytes)
      fatal = new Error(
        "Stress test stopped with less than 5 GiB free disk space",
      );
  } catch (error) {
    event("resource-sampling-error", { error: String(error) });
  } finally {
    resourceBusy = false;
  }
}
async function treeBytes(path) {
  let total = 0;
  let entries;
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
  for (const item of entries) {
    assert.ok(
      !item.isSymbolicLink(),
      "No filesystem links are allowed in the isolated test root",
    );
    const full = scoped(root, join(path, item.name));
    try {
      total += item.isDirectory()
        ? await treeBytes(full)
        : (await stat(full)).size;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return total;
}
function health() {
  if (fatal) throw fatal;
  if (active?.fault) throw active.fault;
}
try {
  event("controller-start", {
    pid: process.pid,
    deadline: manifest.deadline,
    resume,
  });
  state.status = "RUNNING";
  await save();
  pulse = setInterval(() => {
    const now = Date.now();
    const gap = now - lastHeartbeat;
    lastHeartbeat = now;
    state.longestHeartbeatGapMs = Math.max(state.longestHeartbeatGapMs, gap);
    if (gap > 120000)
      fatal = new Error(
        `Heartbeat interruption ${Math.round(gap / 1000)} seconds; uninterrupted stress testing cannot be claimed`,
      );
    void save();
  }, 10000);
  resourceTimer = setInterval(() => void resources(), 30000);
  let expected = state.expectedFingerprint ?? null,
    round = state.counts.cycles ?? 0;
  do {
    state.sessions++;
    active = new Workload({
      root,
      dataRoot: manifest.dataRoot,
      binary: manifest.binary,
      port: 19000 + (process.pid % 10000),
      session: `${state.attempt}-${state.sessions}`,
      count,
      update,
      event,
      addActive,
      rng,
      stage: stageAt(state.activeMilliseconds),
      optimized: true,
    });
    await active.start(
      !(await exists(join(manifest.dataRoot, "catalogue.sqlite3"))),
    );
    if (expected) {
      assert.equal(
        await active.fingerprint(),
        expected,
        "Saved state changed across process restart",
      );
      count("restartChecks");
    } else {
      await active.phase("initial-photo-and-theme-fixtures", () =>
        active.warmup(),
      );
    }
    const sessionStart = Date.now();
    // Alternating long sessions reveal gradual leaks; other sessions repeatedly test close/reopen.
    const longSession =
      stageAt(state.activeMilliseconds) === "2d-rendering-and-navigation" &&
      !state.extendedSessionStarted;
    if (longSession) state.extendedSessionStarted = true;
    const budget = longSession
      ? 8 * 3600000
      : stageAt(state.activeMilliseconds) === "recovery-and-restarts"
        ? 1
        : manifest.requestedSeconds < 3600
          ? 1
          : state.sessions % 6 === 0
            ? 3600000
            : 600000;
    do {
      health();
      active.stage = stageAt(state.activeMilliseconds);
      await active.cycle(++round);
      health();
      await resources("cycle-settled");
      if (round % 10 === 0) {
        state.artifactBytes = await treeBytes(root);
        assert.ok(
          state.artifactBytes <= manifest.limits.artifactBytes,
          "Campaign artifacts exceeded their storage budget",
        );
      }
      const bytes = await treeBytes(manifest.dataRoot);
      state.fixtureBytes = bytes;
      assert.ok(
        bytes <= manifest.limits.fixtureBytes,
        "Isolated test data exceeded its 3 GiB budget; preserve evidence and investigate retention",
      );
      await save();
      if (stopRequested || (await exists(join(root, "STOP")))) break;
    } while (
      Date.now() - sessionStart < budget &&
      state.activeMilliseconds < manifest.requestedSeconds * 1000
    );
    expected = await active.fingerprint();
    state.expectedFingerprint = expected;
    await save();
    const injected =
      manifest.requestedSeconds >= 3600 && state.sessions % 12 === 0;
    const pendingClose =
      manifest.requestedSeconds >= 3600 && state.sessions % 3 === 0
        ? await active.pendingPasteForClose()
        : null;
    await active.stop(injected);
    health();
    if (injected) count("controlledProcessTerminations");
    else count("gracefulCloses");
    const checked = integrity(manifest.dataRoot);
    assert.equal(checked.portraits, 1000);
    count("databaseChecks");
    event("database-ok", checked);
    if (pendingClose) {
      const db = new DatabaseSync(
        join(manifest.dataRoot, "catalogue.sqlite3"),
        { readOnly: true },
      );
      let after;
      try {
        after = db
          .prepare("SELECT thumbnail_path FROM portraits WHERE id=?")
          .get(pendingClose.id).thumbnail_path;
      } finally {
        db.close();
      }
      if (!injected)
        assert.notEqual(
          after,
          pendingClose.previous,
          "Normal close lost an accepted pending photo save",
        );
      if (after)
        assert.ok(
          (await stat(after)).size > 0,
          "Recovery references an incomplete photo",
        );
      pendingClose.data.portraits.find(
        (p) => p.id === pendingClose.id,
      ).thumbnailPath = after;
      expected = stableState(
        pendingClose.data,
        pendingClose.boards,
        pendingClose.notes,
      );
      state.expectedFingerprint = expected;
      count(injected ? "forcedImageRecoveryChecks" : "closeDuringPasteChecks");
      if (!injected) count("pastes");
    }
    active = null;
    if (!stopRequested && !(await exists(join(root, "STOP")))) {
      const started = performance.now();
      await regression({
        root,
        manifest,
        state,
        index: state.counts.nativeRegressionSuites ?? 0,
        event,
        update,
        count,
      });
      addActive(performance.now() - started);
      await save();
    }
    if (stopRequested || (await exists(join(root, "STOP")))) break;
  } while (state.activeMilliseconds < manifest.requestedSeconds * 1000);
  // Always actually reopen the final database and compare acknowledged persisted state.
  active = new Workload({
    root,
    dataRoot: manifest.dataRoot,
    binary: manifest.binary,
    port: 19000 + (process.pid % 10000),
    session: `verify-${state.attempt}`,
    count,
    update,
    event,
  });
  await active.start(false);
  assert.equal(
    await active.fingerprint(),
    expected,
    "Final restart lost acknowledged data",
  );
  count("restartChecks");
  await active.stop();
  active = null;
  integrity(manifest.dataRoot);
  count("databaseChecks");
  assert.equal(
    hash(await readFile(join(project, "ORGANISATION.exe"))),
    manifest.productionSHA256,
    "The production executable changed during the test; review scope",
  );
  state.status =
    stopRequested || (await exists(join(root, "STOP")))
      ? "STOPPED"
      : state.priorFailures.length
        ? "COMPLETED_WITH_PRIOR_FAILURES"
        : manifest.requestedSeconds < 172800
          ? "PILOT_PASSED"
          : "COMPLETED_NEEDS_REVIEW";
  if (
    manifest.requestedSeconds === 172800 &&
    state.status === "COMPLETED_NEEDS_REVIEW"
  ) {
    assert.deepEqual(
      qualification(state),
      [],
      "48-hour qualification gate failed",
    );
  }
  event("controller-finished", { status: state.status, counts: state.counts });
} catch (error) {
  state.status = "FAILED";
  state.failure = {
    message: String(error.stack ?? error),
    at: new Date().toISOString(),
    phase: state.phase,
  };
  event("failure", state.failure);
  if (active) {
    await active.capture(error);
    try {
      await active.stop(true);
    } catch (closeError) {
      event("failure-stop-error", { error: String(closeError) });
    }
    try {
      event("failure-database-check", integrity(manifest.dataRoot));
    } catch (integrityError) {
      event("failure-database-error", { error: String(integrityError) });
    }
  }
  if (!active && state.appPid) {
    await save();
    try {
      await promisify(execFile)(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          join(project, "scripts", "stress", "owned-process.ps1"),
          "-RunDirectory",
          root,
          "-Action",
          "StopNative",
        ],
        { windowsHide: true, timeout: 15000 },
      );
    } catch (cleanupError) {
      event("owned-native-cleanup-error", { error: String(cleanupError) });
    }
  }
  process.exitCode = 1;
} finally {
  clearInterval(pulse);
  clearInterval(resourceTimer);
  state.finishedAt = new Date().toISOString();
  state.appPid = null;
  await save();
  if (lockOwned) await unlink(lockPath);
  console.log(
    JSON.stringify(
      {
        root,
        status: state.status,
        counts: state.counts,
        failure: state.failure,
      },
      null,
      2,
    ),
  );
}
