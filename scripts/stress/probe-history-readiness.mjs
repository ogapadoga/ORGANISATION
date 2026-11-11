import { copyFile, open, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { project, base, directory, atomic } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";

const root = await directory(
  join(base, `history-readiness-probe-${Date.now()}`),
);
const dataRoot = await directory(join(root, "catalogue")),
  binary = join(await directory(join(root, "bin")), "organisation-stress.exe");
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const events = [];
let driver;
function make(session) {
  return new Workload({
    root,
    dataRoot,
    binary,
    port: 29193,
    session,
    count: () => {},
    update: () => {},
    event: (type, data) => events.push({ type, ...data }),
  });
}
async function delayUIRefresh() {
  await driver.page.evaluate(() => {
    const original = window.fetch.bind(window);
    const probe = (window.__stressHistoryProbe = {
      heldUndoLoads: 0,
      redoRequests: 0,
      redoWhileBusy: 0,
      delayNext: false,
    });
    document.addEventListener(
      "keydown",
      (event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "y"
        ) {
          const redo = document.querySelector(
            '.gallery-workspace-controls button[title^="Redo"]',
          );
          if (redo?.disabled) probe.redoWhileBusy++;
        }
      },
      true,
    );
    window.fetch = async (url, init, ...rest) => {
      const route = decodeURIComponent(
        new URL(typeof url === "string" ? url : url.url, location.href)
          .pathname,
      );
      const direct = window.__stressProbeDriverCall === true;
      const args = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      if (route === "/catalogue_tools" && args.action?.kind === "redo")
        probe.redoRequests++;
      const response = await original(url, init, ...rest);
      if (route === "/catalogue_tools" && args.action?.kind === "undo")
        probe.delayNext = true;
      if (route === "/load_catalogue" && !direct && probe.delayNext) {
        probe.delayNext = false;
        probe.heldUndoLoads++;
        // Delay delivery of a real response only. Native writes and history are untouched.
        await new Promise((done) => setTimeout(done, 1500));
      }
      return response;
    };
  });
  const originalCall = driver.call.bind(driver);
  driver.call = async (command, args = {}, timeout = 30000) => {
    if (command !== "load_catalogue")
      return originalCall(command, args, timeout);
    driver.event("native-action", { command, args });
    return driver.page.evaluate((args) => {
      // Mark only this synchronous invocation; UI requests remain independently delayed.
      window.__stressProbeDriverCall = true;
      try {
        return window.__TAURI_INTERNALS__.invoke("load_catalogue", args);
      } finally {
        window.__stressProbeDriverCall = false;
      }
    }, args);
  };
}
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
  await atomic(join(dataRoot, ".stress-isolation.json"), {
    purpose: "organisation-stress-test",
    applicationIdentity: "com.local.organisation.stresstest",
    runId: randomUUID(),
  });
  driver = make("initial");
  await driver.start(true);
  const fingerprint = await driver.fingerprint();
  await delayUIRefresh();
  await driver.phase("initial-history-cycle", () => driver.deletion());
  await driver.canvasAndSearch(96);
  await driver.phase("fit-zoom-history-cycle", () => driver.deletion());
  const probe = await driver.page.evaluate(() => window.__stressHistoryProbe);
  assert.equal(probe.heldUndoLoads, 4);
  assert.equal(probe.redoRequests, 2);
  assert.equal(probe.redoWhileBusy, 0);
  assert.equal(await driver.fingerprint(), fingerprint);
  await driver.page.screenshot({ path: join(root, "history-ready.png") });
  await driver.stop();
  integrity(dataRoot);
  driver = make("restarted");
  await driver.start(false);
  assert.equal(await driver.fingerprint(), fingerprint);
  await driver.stop();
  const result = {
    status: "PASS",
    root,
    delayMs: 1500,
    deleteUndoRedoCycles: 2,
    heldUndoLoads: probe.heldUndoLoads,
    redoRequests: probe.redoRequests,
    redoWhileBusy: probe.redoWhileBusy,
    restartPreserved: true,
    portraits: integrity(dataRoot).portraits,
  };
  await atomic(join(root, "result.json"), result);
  console.log(JSON.stringify(result));
} catch (error) {
  await driver?.capture(error);
  const probe =
    driver?.page && !driver.page.isClosed()
      ? await driver.page.evaluate(() => window.__stressHistoryProbe)
      : null;
  await atomic(join(root, "result.json"), {
    status: "FAIL",
    error: String(error.stack ?? error),
    probe,
  });
  throw error;
} finally {
  if (driver?.child?.exitCode === null && driver.child.signalCode === null)
    await driver.stop(true);
  await writeFile(join(root, "events.json"), JSON.stringify(events, null, 2));
  await unlink(join(base, "controller.lock"));
}
