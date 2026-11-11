import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
export const workspace = await realpath(resolve(import.meta.dirname, ".."));
export const normalized = (path) =>
  path
    .replace(/^\\\\\?\\/, "")
    .replaceAll("/", "\\")
    .toLowerCase();

export async function makeFixture(label) {
  const fixtures = join(workspace, "test-data");
  await mkdir(fixtures, { recursive: true });
  assert.equal(normalized(await realpath(fixtures)), normalized(fixtures));
  const base = await mkdtemp(join(fixtures, label + "-"));
  const library = join(base, "com.local.organisation.v3");
  const temp = join(base, "temp");
  await mkdir(library);
  await mkdir(temp);
  await writeFile(
    join(library, ".v3-isolation.json"),
    JSON.stringify({
      applicationIdentity: "com.local.organisation.v3",
      disposable: true,
    }),
    { flag: "wx" },
  );
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(ORGANISATION_|WEBVIEW2_)/i.test(key)) delete env[key];
  }
  return {
    base,
    library,
    env: {
      ...env,
      ORGANISATION_V3_ISOLATED_PROFILE: library,
      TEMP: temp,
      TMP: temp,
    },
  };
}

export async function verificationSession(label) {
  assert.equal(
    process.argv.length,
    3,
    "Pass the explicit V3 executable path after --",
  );
  const exe = await realpath(resolve(process.argv[2]));
  assert.ok(
    ["artifacts", "test-data", "src-tauri/target/release"].some((directory) =>
      normalized(exe).startsWith(normalized(join(workspace, directory)) + "\\"),
    ),
    "Use a V3 build from this checkout's release, artifacts or test-data directory",
  );
  const pkg = JSON.parse(
    await readFile(join(workspace, "package.json"), "utf8"),
  );
  const build = JSON.parse(
    (
      await run(exe, ["--build-identity"], {
        windowsHide: true,
        timeout: 5000,
      })
    ).stdout,
  );
  assert.equal(build.application, "ORGANISATION V3");
  assert.equal(build.version, pkg.version);
  assert.equal(build.edition, "desktop");
  assert.equal(build.profile, "release");
  assert.equal(
    build.isolatedProfileSupport,
    true,
    "Executable does not support isolated verification",
  );
  const fixture = await makeFixture(label);
  const sha256 = createHash("sha256")
    .update(await readFile(exe))
    .digest("hex");
  const output = join(
    workspace,
    "evidence",
    "stabilization",
    basename(fixture.base),
  );
  await mkdir(output, { recursive: true });
  console.log("Verification evidence: " + output);
  return { ...fixture, exe, build, sha256, output };
}

export async function browserSession(env) {
  const listener = createServer();
  await new Promise((done, fail) => {
    listener.once("error", fail);
    listener.listen(0, "127.0.0.1", done);
  });
  const port = listener.address().port;
  await new Promise((done, fail) =>
    listener.close((error) => (error ? fail(error) : done())),
  );
  const marker = "OrganisationV3Verification-" + randomUUID();
  return {
    port,
    marker,
    endpoint: "http://127.0.0.1:" + port,
    env: {
      ...env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: [
        "--remote-debugging-port=" + port,
        "--host-resolver-rules=MAP * ~NOTFOUND",
        "--user-agent=" + marker,
      ].join(" "),
    },
  };
}

export async function verifyPage(page, marker) {
  // CDP can attach to the initial empty document before Tauri navigates.
  await page.waitForFunction(
    (expected) =>
      navigator.userAgent === expected && Boolean(window.__TAURI_INTERNALS__),
    marker,
    { timeout: 10000 },
  );
}
