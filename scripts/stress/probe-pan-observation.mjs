import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { join } from "node:path";
import { project } from "./support.mjs";

// Exercise the real native gesture assertions after observation is deliberately
// delayed beyond the animation. The guarded launcher owns isolation and locking.
const child = spawn(
  process.execPath,
  [join(project, "scripts", "stress", "qualify-native-suites.mjs"), "23", "24"],
  {
    cwd: project,
    windowsHide: true,
    stdio: "inherit",
    env: { ...process.env, ORGANISATION_PAN_OBSERVATION_DELAY_MS: "1200" },
  },
);
const [code, signal] = await once(child, "exit");
assert.equal(signal, null, "Native observation regression was interrupted");
assert.equal(code, 0, "Native observation regression failed");
