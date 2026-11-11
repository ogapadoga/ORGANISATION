import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, toNamespacedPath } from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { runInNewContext } from "node:vm";
import { relative, isAbsolute } from "node:path";
import { nativeSpawnPrefix } from "./regressions.mjs";
import {
  scoped,
  duration,
  atomic,
  stableState,
  random,
  stageAt,
  qualification,
  project,
  base,
  capturedBuild,
} from "./support.mjs";

const runFile = promisify(execFile);
test("native launcher reports its owned child even when a legacy module shadows Node process", () => {
  const data = join(base, "adapter-unit-fixture");
  const manifest = {
    id: "00000000-0000-4000-8000-000000000001",
    binary: join(data, "bin", "organisation-stress.exe"),
  };
  const messages = [],
    markers = [];
  let onExit;
  const child = {
    pid: 12345,
    once(name, callback) {
      assert.equal(name, "exit");
      onExit = callback;
    },
  };
  const context = {
    process: { pid: 4321, send: (message) => messages.push(message) },
    __stressOriginalSpawn(binary) {
      assert.equal(binary, manifest.binary);
      return child;
    },
    __smkdir() {},
    __swrite(path, body) {
      markers.push({ path, body: JSON.parse(body) });
    },
    __sresolve: resolve,
    __srelative: relative,
    __sabsolute: isAbsolute,
  };
  const prefix = nativeSpawnPrefix(data, manifest);
  const body = prefix.slice(prefix.indexOf("function spawn"));
  runInNewContext(
    "let process;\n" +
      body +
      '\nprocess=spawn("unused",[],{env:{ORGANISATION_DATA_DIR:' +
      JSON.stringify(join(data, "catalogue")) +
      "}});",
    context,
  );
  assert.deepEqual(
    messages.map((message) => message.appPid),
    [12345],
  );
  assert.equal(messages[0].appParentPid, 4321);
  assert.equal(markers[0].body.runId, manifest.id);
  onExit();
  assert.deepEqual(
    messages.map((message) => message.appPid),
    [12345, null],
  );
});
const metricsPath = process.env.ORGANISATION_STRESS_METRICS_PATH
  ? scoped(
      join(project, "scripts", "stress"),
      resolve(process.env.ORGANISATION_STRESS_METRICS_PATH),
    )
  : join(project, "scripts", "stress", "metrics.ps1");

test("native launch requires the exact capture-attested build, rejecting legacy/ordinary hashes and wrong modes", () => {
  const good = {
    sha256: "guarded-sha",
    folderDispatch: "captured-no-os-launch",
  };
  const registry = {
    version: 1,
    builds: [good, { sha256: "ordinary-sha", folderDispatch: "real-os" }],
  };
  assert.equal(capturedBuild("guarded-sha", registry), good);
  assert.throws(
    () => capturedBuild("legacy-sha", registry),
    /without a verified/,
  );
  assert.throws(
    () => capturedBuild("ordinary-sha", registry),
    /without a verified/,
  );
  assert.throws(
    () => capturedBuild("guarded-sha", { version: 0, builds: [good] }),
    /without a verified/,
  );
  assert.throws(() => capturedBuild("guarded-sha", {}), /without a verified/);
});

test("seeded chaotic sequences replay exactly and every campaign boundary is mapped", () => {
  const a = random(345),
    b = random(345),
    c = random(346);
  const sequence = (r) => Array.from({ length: 100 }, () => r.next());
  assert.deepEqual(sequence(a), sequence(b));
  assert.notDeepEqual(sequence(random(345)), sequence(c));
  assert.equal(stageAt(0), "baseline-and-assault");
  assert.equal(stageAt(4 * 3600000), "images-and-deletion");
  assert.equal(stageAt(12 * 3600000), "2d-rendering-and-navigation");
  assert.equal(stageAt(20 * 3600000), "seeded-chaos");
  assert.equal(stageAt(28 * 3600000), "recovery-and-restarts");
  assert.equal(stageAt(36 * 3600000), "mixed-regressions");
  assert.equal(stageAt(44 * 3600000), "final-validation");
});
test("48-hour qualification rejects wall-clock-only, interrupted and repaired attempts", () => {
  const state = {
    activeMilliseconds: 172800000,
    longestHeartbeatGapMs: 10001,
    counts: { cycles: 101, pastes: 1001, uiActions: 10001, restartChecks: 25 },
    priorFailures: [],
  };
  assert.deepEqual(qualification(state), []);
  assert.ok(qualification({ ...state, activeMilliseconds: 1000 }).length);
  for (const value of [undefined, NaN, Infinity, "172800000"])
    assert.ok(qualification({ ...state, activeMilliseconds: value }).length);
  assert.ok(qualification({ ...state, longestHeartbeatGapMs: 180000 }).length);
  assert.ok(
    qualification({ ...state, priorFailures: [{ failure: "fixed" }] }).length,
  );
});

test("stress scope rejects sibling, root, traversal and absolute escapes", () => {
  const root = join(tmpdir(), "organisation-stress");
  for (const candidate of [root, join(root, "..", "private"), root + "-other"])
    assert.throws(() => scoped(root, candidate));
  assert.equal(
    scoped(root, join(root, "fixture", "data")),
    join(root, "fixture", "data"),
  );
});
test("stress scope treats Windows extended and ordinary paths as the same boundary", () => {
  const root = join(tmpdir(), "organisation-stress"),
    child = join(root, "backups", "verified Ω.organisation-backup");
  for (const boundary of [root, toNamespacedPath(root)])
    for (const candidate of [child, toNamespacedPath(child)])
      assert.equal(scoped(boundary, candidate), resolve(candidate));
  if (process.platform === "win32") {
    const share = "\\\\fixture-server\\isolated-share\\run";
    const file = join(share, "backups", "fixture.organisation-backup");
    assert.equal(scoped(share, toNamespacedPath(file)), toNamespacedPath(file));
    assert.equal(scoped(toNamespacedPath(share), file), file);
  }
});
test("extended-path equivalence still rejects roots, siblings, traversal and devices", () => {
  const root = join(tmpdir(), "organisation-stress");
  for (const boundary of [root, toNamespacedPath(root)])
    for (const candidate of [
      root,
      root + "-other",
      join(root, "..", "private"),
      join(root, "backup", "..", "..", "private"),
    ])
      assert.throws(() => scoped(boundary, toNamespacedPath(candidate)));
  if (process.platform === "win32") {
    for (const candidate of [
      "\\\\.\\C:\\private",
      "\\\\?\\GLOBALROOT\\Device\\HarddiskVolume1\\private",
      "\\\\?\\UNC\\other-server\\private-share\\file",
      "\\\\?\\D:\\private",
    ])
      assert.throws(() => scoped(root, candidate));
  }
});
test("two-day duration cannot silently expand or accept invalid input", () => {
  assert.equal(duration([]), 172800);
  assert.equal(duration(["--seconds", "120"]), 120);
  for (const raw of ["", "NaN", "0", "-1", "172801", "60.5"])
    assert.throws(() => duration(["--seconds", raw]));
});
test("restart fingerprint catches lost names, photos, positions, board content and notes", () => {
  const data = {
    sections: [{ id: "blush" }],
    portraits: [
      {
        id: "1",
        displayName: "Name",
        sectionId: "blush",
        thumbnailPath: "a.png",
        sortOrder: 0,
      },
    ],
  };
  const original = stableState(
    data,
    [{ document: { id: "board", nodes: [{ x: 2 }] } }],
    [{ id: "note", body: "Keep" }],
  );
  for (const patch of [
    { displayName: "Lost" },
    { thumbnailPath: null },
    { sortOrder: 1 },
  ])
    assert.notEqual(
      stableState(
        { ...data, portraits: [{ ...data.portraits[0], ...patch }] },
        [{ document: { id: "board", nodes: [{ x: 2 }] } }],
        [{ id: "note", body: "Keep" }],
      ),
      original,
    );
  assert.notEqual(
    stableState(
      data,
      [{ document: { id: "board", nodes: [{ x: 3 }] } }],
      [{ id: "note", body: "Keep" }],
    ),
    original,
  );
  assert.notEqual(
    stableState(
      data,
      [{ document: { id: "board", nodes: [{ x: 2 }] } }],
      [{ id: "note", body: "Lost" }],
    ),
    original,
  );
});
test("atomic status publishing replaces a complete readable document", async () => {
  const root = await mkdtemp(join(tmpdir(), "organisation-stress-test-"));
  try {
    const file = join(root, "status.json");
    await atomic(file, { status: "RUNNING" });
    await atomic(file, { status: "DONE", counts: [1, 2] });
    assert.deepEqual(JSON.parse(await readFile(file)), {
      status: "DONE",
      counts: [1, 2],
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("resource report excludes unavailable/partial samples from memory statistics and preserves diagnostic changes", async () => {
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, "report-metrics-check-"));
  try {
    await atomic(join(root, "manifest.json"), {
      id: "diagnostic-fixture",
      startedAt: "2026-10-30T00:00:00Z",
      binarySHA256: "fixture",
      build: "test fixture",
      randomSeed: 1,
    });
    await atomic(join(root, "status.json"), {
      status: "RUNNING",
      activeMilliseconds: 1000,
      elapsedSeconds: 1,
      longestHeartbeatGapMs: 10000,
      counts: {},
    });
    const samples = [
      { WorkingBytes: 100 },
      {
        WorkingBytes: null,
        SampleComplete: false,
        RootAvailable: false,
        SamplerVersion: "v2",
      },
      {
        WorkingBytes: 75,
        SampleComplete: false,
        RootAvailable: true,
        SamplerVersion: "v2",
      },
      {
        WorkingBytes: 120,
        SampleComplete: true,
        RootAvailable: true,
        SamplerVersion: "v2",
      },
    ];
    await writeFile(
      join(root, "resources.jsonl"),
      samples.map((s) => JSON.stringify(s)).join("\n") + "\n",
    );
    await writeFile(
      join(root, "events.jsonl"),
      JSON.stringify({
        type: "resource-sampling-error",
        error: "recorded fixture error",
      }) + "\n",
    );
    await writeFile(
      join(root, "diagnostic-revisions.jsonl"),
      JSON.stringify({
        at: "2026-10-30T00:00:01Z",
        reason: "fixture diagnostic correction",
      }) + "\n",
    );
    await runFile(
      process.execPath,
      [join(project, "scripts", "stress", "report.mjs"), root],
      { windowsHide: true, timeout: 10000 },
    );
    const report = JSON.parse(
      await readFile(join(root, "report.json"), "utf8"),
    );
    assert.equal(report.resources.samples, 4);
    assert.equal(report.resources.usableWorkingSamples, 2);
    assert.equal(report.resources.completeWorkingSamples, 1);
    assert.equal(report.resources.legacyFiniteWorkingSamples, 1);
    assert.equal(report.resources.incompleteSamples, 2);
    assert.equal(report.resources.unavailableWorkingSamples, 1);
    assert.equal(report.resources.averageWorkingBytes, 110);
    assert.equal(report.resources.peakWorkingBytes, 120);
    assert.equal(report.resources.samplingFailures, 1);
    assert.equal(report.diagnosticRevisions.length, 1);
    assert.ok(report.verdict.startsWith("PARTIAL"));
    assert.match(
      await readFile(join(root, "REPORT.md"), "utf8"),
      /excluded rather than counted as zero/,
    );
    assert.match(
      await readFile(join(root, "REPORT.md"), "utf8"),
      /Legacy completeness cannot be reconstructed or certified retrospectively/,
    );
  } finally {
    scoped(base, root);
    await rm(root, { recursive: true, force: true });
  }
});
test(
  "Windows sampler records missing handles, exited processes and reused identities as unavailable",
  { skip: process.platform !== "win32", timeout: 30000 },
  async () => {
    const scenarios = {
      MissingHandle: "process-handle-unavailable",
      Exited: "process-exited",
      ReusedIdentity: "process-identity-changed",
    };
    for (const [scenario, reason] of Object.entries(scenarios)) {
      const { stdout } = await runFile(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          join(project, "scripts", "stress", "metrics-fixture.ps1"),
          "-SamplerPath",
          metricsPath,
          "-Scenario",
          scenario,
        ],
        { windowsHide: true, timeout: 10000 },
      );
      const sample = JSON.parse(stdout);
      assert.equal(sample.RootAvailable, false);
      assert.equal(sample.SampleComplete, false);
      assert.equal(sample.WorkingBytes, null);
      assert.deepEqual(sample.SkippedProcesses, [
        { Pid: 424242, Reason: reason },
      ]);
    }
  },
);
test(
  "Windows sampler collects a real owned helper tree then reports its exit without a false zero sample",
  { skip: process.platform !== "win32", timeout: 45000 },
  async () => {
    const helper = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
      windowsHide: true,
      stdio: "ignore",
    });
    await once(helper, "spawn");
    const sample = async () =>
      JSON.parse(
        (
          await runFile(
            "powershell.exe",
            [
              "-NoProfile",
              "-NonInteractive",
              "-File",
              metricsPath,
              "-TestProcessId",
              String(helper.pid),
            ],
            { windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 },
          )
        ).stdout,
      );
    try {
      for (let i = 0; i < 2; i++) {
        const read = await sample();
        assert.equal(read.RootAvailable, true);
        assert.equal(read.SampleComplete, true);
        assert.ok(read.WorkingBytes > 0);
        assert.ok(read.PrivateBytes > 0);
        assert.ok(
          read.Processes.some(
            (p) => p.Pid === helper.pid && p.Name === "node.exe",
          ),
        );
        assert.ok(read.DurationMs < 15000);
      }
      const ended = once(helper, "exit");
      helper.kill();
      await ended;
      const read = await sample();
      assert.equal(read.RootAvailable, false);
      assert.equal(read.SampleComplete, false);
      assert.equal(read.WorkingBytes, null);
      assert.ok(read.SkippedProcesses.some((p) => p.Pid === helper.pid));
    } finally {
      if (helper.exitCode === null && helper.signalCode === null) {
        const ended = once(helper, "exit");
        helper.kill();
        await ended;
      }
    }
  },
);
