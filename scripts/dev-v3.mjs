import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeFixture, workspace } from "./verification-session.mjs";

const port = Number(process.env.ORGANISATION_V3_DEV_PORT ?? 1420);
assert.ok(
  Number.isInteger(port) && port >= 1024 && port <= 65535,
  "Choose a valid Vite port",
);
const fixture = await makeFixture("desktop-dev");
const config = join(fixture.base, "tauri.dev.json");
await writeFile(
  config,
  JSON.stringify({
    build: {
      devUrl: "http://localhost:" + port,
      beforeDevCommand: "npm run dev -- --port " + port,
    },
  }),
);
console.log("Disposable V3 development profile: " + fixture.library);
const tauri = join(workspace, "node_modules", "@tauri-apps", "cli", "tauri.js");
const child = spawn(process.execPath, [tauri, "dev", "--config", config], {
  cwd: workspace,
  env: fixture.env,
  stdio: "inherit",
  windowsHide: true,
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
