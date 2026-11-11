import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { appendFileSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  base,
  project,
  scoped,
  directory,
  load,
  exists,
  atomic,
  sleep,
} from "./support.mjs";

const args = process.argv.slice(2),
  index = args.indexOf("--run-dir");
assert.ok(index >= 0, "An explicit run directory is required");
const root = scoped(base, resolve(args[index + 1]));
await directory(root);
const log = (type, details = {}) =>
  appendFileSync(
    join(root, "supervisor.jsonl"),
    JSON.stringify({ at: new Date().toISOString(), type, ...details }) + "\n",
  );
let stop = false,
  child,
  killer;
process.on("SIGTERM", () => {
  stop = true;
});
process.on("SIGINT", () => {
  stop = true;
});
const identity = {
  pid: process.pid,
  root,
  startedAt: new Date().toISOString(),
};
await atomic(join(root, "supervisor.json"), identity);
const out = await import("node:fs").then((m) =>
  m.openSync(join(root, "controller.stdout.log"), "a"),
);
const err = await import("node:fs").then((m) =>
  m.openSync(join(root, "controller.stderr.log"), "a"),
);
try {
  const powerGuard = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      join(project, "scripts", "stress", "awake-guard.ps1"),
      "-RunDirectory",
      root,
    ],
    { cwd: project, windowsHide: true, stdio: ["ignore", out, err] },
  );
  powerGuard.once("error", (error) =>
    log("awake-guard-error", { error: String(error) }),
  );
  log("awake-guard-started", { pid: powerGuard.pid });
  child = spawn(
    process.execPath,
    [join(project, "scripts", "stress", "run.mjs"), ...args],
    { cwd: project, windowsHide: true, stdio: ["ignore", out, err] },
  );
  child.on("error", (error) => {
    log("controller-spawn-error", { error: String(error) });
    stop = true;
  });
  log("controller-started", { pid: child.pid, args });
  let staleSince = null;
  while (child.exitCode === null && child.signalCode === null) {
    if (stop)
      await writeFile(join(root, "STOP"), "Supervisor stop requested\n");
    let state;
    if (await exists(join(root, "status.json")))
      state = await load(join(root, "status.json"));
    const lag = state
      ? Date.now() - Date.parse(state.updatedAt)
      : Date.now() - Date.parse(identity.startedAt);
    await atomic(join(root, "watchdog.json"), {
      ...identity,
      updatedAt: new Date().toISOString(),
      controllerPid: child.pid,
      controllerStatus: state?.status ?? "STARTING",
      heartbeatLagSeconds: lag / 1000,
    });
    if (lag > 180000) {
      log("controller-stalled", { lag, phase: state?.phase });
      staleSince ??= Date.now();
      await writeFile(
        join(root, "STOP"),
        "Independent watchdog detected a stalled controller\n",
      );
      if (Date.now() - staleSince > 30000) {
        // Only the spawned child handle is killed here. Native cleanup below checks executable identity.
        child.kill();
        break;
      }
    }
    await sleep(5000);
  }
  for (
    let i = 0;
    i < 20 && child.exitCode === null && child.signalCode === null;
    i++
  )
    await sleep(100);
  const state = (await exists(join(root, "status.json")))
    ? await load(join(root, "status.json"))
    : null;
  if (!state || ["RUNNING", "STARTING"].includes(state.status)) {
    if (state?.appPid) {
      killer = spawn(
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
        { cwd: project, windowsHide: true, stdio: ["ignore", out, err] },
      );
      await new Promise((done) => {
        killer.once("exit", done);
        killer.once("error", (error) => {
          log("owned-cleanup-error", { error: String(error) });
          done();
        });
      });
    }
    const failed = {
      ...state,
      status: "INTERRUPTED",
      updatedAt: new Date().toISOString(),
      failure: {
        message:
          "Independent watchdog observed controller exit/stall before a terminal result",
        at: new Date().toISOString(),
      },
      supervisorExitCode: child.exitCode,
    };
    await atomic(join(root, "status.json"), failed);
    const lock = join(base, "controller.lock");
    if (await exists(lock)) {
      const value = await load(lock);
      if (value.pid === child.pid && value.root === root) await unlink(lock);
    }
  }
  log("supervisor-finished", {
    controllerExitCode: child.exitCode,
    controllerSignal: child.signalCode,
    status: (await load(join(root, "status.json"))).status,
  });
  const reporter = spawn(
    process.execPath,
    [join(project, "scripts", "stress", "report.mjs"), root],
    { cwd: project, windowsHide: true, stdio: ["ignore", out, err] },
  );
  await new Promise((done) => {
    reporter.once("exit", (code) => {
      log("report-generated", { code });
      done();
    });
    reporter.once("error", (error) => {
      log("report-generation-error", { error: String(error) });
      done();
    });
  });
} finally {
  await atomic(join(root, "supervisor.json"), {
    ...identity,
    finishedAt: new Date().toISOString(),
    controllerPid: child?.pid ?? null,
  });
}
