import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  browserSession,
  makeFixture,
  normalized,
  workspace,
} from "./verification-session.mjs";

// The seeded interaction suites need the debug build; they must never discover
// an installed executable or use the everyday V3 library.
export async function nativeInteractionSession(label) {
  const expected = join(
    workspace,
    "src-tauri/target/debug/organisation-v3.exe",
  );
  const executable = await realpath(expected);
  assert.equal(normalized(executable), normalized(expected));
  const { stdout } = await promisify(execFile)(
    executable,
    ["--build-identity"],
    {
      windowsHide: true,
      timeout: 5000,
    },
  );
  const build = JSON.parse(stdout);
  assert.equal(build.application, "ORGANISATION V3");
  assert.equal(build.profile, "debug");
  assert.equal(build.isolatedProfileSupport, true);
  const fixture = await makeFixture(label);
  const session = await browserSession(fixture.env);
  return { ...session, executable, root: fixture.library };
}
