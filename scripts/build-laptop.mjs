import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const debug = process.argv.includes("--debug");
const result = spawnSync(
  process.execPath,
  [
    resolve("node_modules/@tauri-apps/cli/tauri.js"),
    "build",
    "--no-bundle",
    "--features",
    "laptop",
    "--config",
    "src-tauri/tauri.laptop.conf.json",
    ...(debug ? ["--debug"] : []),
    "--",
    "--locked",
  ],
  {
    cwd: resolve(import.meta.dirname, ".."),
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      CARGO_INCREMENTAL: "0",
      CARGO_TARGET_DIR: resolve("src-tauri/target"),
    },
  },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const destination = debug
  ? resolve("test-data/laptop-bin/organisation-v3.exe")
  : resolve("ORGANISATION V3 Laptop.exe");
if (debug) mkdirSync(resolve("test-data/laptop-bin"), { recursive: true });
copyFileSync(
  resolve(`src-tauri/target/${debug ? "debug" : "release"}/organisation-v3.exe`),
  destination,
);
console.log(`Laptop executable: ${destination}`);
