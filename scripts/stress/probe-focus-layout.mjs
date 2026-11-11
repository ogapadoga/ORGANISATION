import { copyFile, open, unlink, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { project, base, directory, atomic, hash } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";
import { regression } from "./regressions.mjs";

const root = await directory(join(base, `focus-layout-probe-${Date.now()}`));
const dataRoot = await directory(join(root, "catalogue")),
  binary = join(await directory(join(root, "bin")), "organisation-stress.exe"),
  runId = randomUUID();
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const events = [],
  state = {},
  immediate = [];
let driver;
function make(session) {
  return new Workload({
    root,
    dataRoot,
    binary,
    port: 29194,
    session,
    count: () => {},
    update: () => {},
    event: (type, data) => events.push({ type, ...data }),
  });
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
    runId,
  });
  // Exercise the actual legacy assertion body, not a weaker parallel assertion.
  const source = await readFile(
      join(project, "scripts", "native-photos-per-row.mjs"),
      "utf8",
    ),
    from = source.indexOf("async function assertFocusFill() {"),
    to = source.indexOf("async function start(", from);
  assert.ok(
    from >= 0 && to > from,
    "The native focus-assertion boundary changed; review this probe",
  );
  const report = { measurements: [] };
  driver = make("initial");
  await driver.start(true);
  await driver.page.addInitScript(() => {
    const Native = window.ResizeObserver;
    window.ResizeObserver = class extends Native {
      constructor(callback) {
        super((entries, observer) => {
          const delay = window.__stressResizeDelay ?? 0;
          if (
            delay &&
            entries.some((entry) =>
              entry.target.classList.contains("catalogue"),
            )
          )
            setTimeout(() => callback(entries, observer), delay);
          else callback(entries, observer);
        });
      }
    };
  });
  await driver.reload();
  const cdp = await driver.browser.contexts()[0].newCDPSession(driver.page);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await driver.click(
    driver.page.getByRole("button", { name: "Powder", exact: true }),
  );
  await expect
    .poll(() =>
      driver.page
        .locator(".section:not([hidden]) .virtual-grid")
        .getAttribute("data-columns"),
    )
    .not.toBe(null);
  const checkFocus = new Function(
    "canvas",
    "assert",
    "report",
    "expect",
    source.slice(from, to) + "\nreturn assertFocusFill;",
  )(() => driver.page.locator(".catalogue"), assert, report, expect);
  // Baseline is allowed to settle before injecting a slower viewport observer.
  await expect(async () => {
    await checkFocus();
  }).toPass({ timeout: 5000 });
  await driver.click(
    driver.page.getByRole("button", { name: "Enter Zen Mode" }),
  );
  await expect(driver.page.locator(".app.zen-mode")).toBeVisible();
  await expect(async () => {
    await checkFocus();
  }).toPass({ timeout: 5000 });
  const fingerprint = await driver.fingerprint();
  await driver.page.evaluate(() => {
    window.__stressResizeDelay = 500;
  });
  for (const [width, height] of [
    [1180, 720],
    [1920, 1080],
    [1440, 960],
  ]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await driver.page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    immediate.push(
      await driver.page
        .locator(".catalogue")
        .evaluate((el) => ({
          canvas: el.clientWidth,
          section: el
            .querySelector(".section:not([hidden])")
            .getBoundingClientRect().width,
        })),
    );
    await checkFocus();
  }
  await driver.page.screenshot({ path: join(root, "focus-settled.png") });
  assert.equal(await driver.fingerprint(), fingerprint);
  await driver.page.evaluate(() => {
    window.__stressResizeDelay = 0;
  });
  await driver.stop();
  integrity(dataRoot);
  driver = make("restarted");
  await driver.start(false);
  assert.equal(await driver.fingerprint(), fingerprint);
  await driver.stop();
  // Run the complete original native suite with its normal controls and assertions.
  await regression({
    root,
    manifest: { id: runId, binary },
    state,
    index: 2,
    event: (type, data) => events.push({ type, ...data }),
    update: (values) => Object.assign(state, values),
    count: () => {},
  });
  const result = {
    status: "PASS",
    root,
    resizeDelayMs: 500,
    viewportChanges: 3,
    nativeSuite: "photos-per-row",
    restartPreserved: true,
    portraits: integrity(dataRoot).portraits,
    assertionSourceSHA256: hash(source.slice(from, to)),
    immediate,
    measurements: report.measurements,
  };
  await atomic(join(root, "result.json"), result);
  console.log(JSON.stringify(result));
} catch (error) {
  await driver?.capture(error);
  await atomic(join(root, "result.json"), {
    status: "FAIL",
    error: String(error.stack ?? error),
    immediate,
  });
  throw error;
} finally {
  if (driver?.child?.exitCode === null && driver.child.signalCode === null)
    await driver.stop(true);
  await writeFile(join(root, "events.json"), JSON.stringify(events, null, 2));
  await unlink(join(base, "controller.lock"));
}
