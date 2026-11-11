import { spawn } from "node:child_process";
import { resolve } from "node:path";
const count = Number(process.argv[2] ?? 1000);
if (![50, 250, 1000, 10000].includes(count))
  throw new Error("Use 50, 250, 1000, or 10000.");
const root = resolve(`test-data/seed-${count}-${Date.now()}`);
console.log(`Starting isolated development catalogue: ${root}`);
const child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
  env: {
    ...process.env,
    ORGANISATION_DATA_DIR: root,
    ORGANISATION_SEED: String(count),
  },
  stdio: "inherit",
});
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
