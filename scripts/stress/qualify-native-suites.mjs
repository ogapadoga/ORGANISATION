import { copyFile, open, unlink, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { base, project, directory, atomic } from "./support.mjs";
import { regression, suites } from "./regressions.mjs";

const from = Number(process.argv[2] ?? 0);
const until = Number(process.argv[3] ?? suites.length);
assert.ok(Number.isInteger(from) && from >= 0 && from < suites.length);
assert.ok(Number.isInteger(until) && until > from && until <= suites.length);
const root = await directory(join(base, `native-preflight-${Date.now()}`));
const binary = join(
  await directory(join(root, "bin")),
  "organisation-stress.exe",
);
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const manifest = {
  id: randomUUID(),
  root,
  binary,
  startedAt: new Date().toISOString(),
  purpose: "Short native-suite preflight; never a 48-hour qualification",
};
const state = {
  status: "RUNNING",
  controllerPid: process.pid,
  appPid: null,
  counts: {},
  regressions: {},
  from,
  requestedSuites: suites.slice(from, until),
};
const events = createWriteStream(join(root, "events.jsonl"));
const event = (type, data) =>
  events.write(
    JSON.stringify({ at: new Date().toISOString(), type, ...data }) + "\n",
  );
const update = (value) => Object.assign(state, value);
const count = (key) => (state.counts[key] = (state.counts[key] ?? 0) + 1);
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
  await atomic(join(root, "manifest.json"), manifest);
  for (let index = from; index < until; index++) {
    state.phase = `native-regression:${suites[index]}`;
    await atomic(join(root, "status.json"), {
      ...state,
      updatedAt: new Date().toISOString(),
    });
    await regression({ root, manifest, state, index, event, update, count });
    await atomic(join(root, "status.json"), {
      ...state,
      updatedAt: new Date().toISOString(),
    });
    console.log(`PASS ${suites[index]}`);
  }
  state.status = "PASS";
} catch (error) {
  state.status = "FAIL";
  state.error = String(error.stack ?? error);
  throw error;
} finally {
  state.finishedAt = new Date().toISOString();
  await atomic(join(root, "status.json"), state);
  await new Promise((resolve) => events.end(resolve));
  // A watchdog interruption can leave an app for identity-verified investigation.
  // Never kill by a reported PID, nor release that campaign lock prematurely.
  if (!state.appPid) await unlink(join(base, "controller.lock"));
  else
    await writeFile(
      join(root, "ATTENTION.txt"),
      "Inspect the exact recorded native process identity before cleanup. The lock remains held.\n",
    );
  console.log(JSON.stringify({ root, ...state }));
}
