import { copyFile, open, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { base, project, directory, atomic } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";
import { resetCanvasForMeasurement } from "./canvas-settling.mjs";

const legacy = process.argv.includes("--legacy-reset");
const root = await directory(join(base, `zoom-pan-settling-${Date.now()}`));
const dataRoot = await directory(join(root, "catalogue"));
const binary = join(
  await directory(join(root, "bin")),
  "organisation-stress.exe",
);
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const events = [],
  result = { status: "PENDING", root, legacy };
let driver;
const make = (session) =>
  new Workload({
    root,
    dataRoot,
    binary,
    port: 29197,
    session,
    count: () => {},
    update: () => {},
    event: (type, data) => events.push({ type, ...data }),
  });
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
  const page = driver.page,
    gallery = page.locator(".catalogue");
  const cdp = await driver.browser.contexts()[0].newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const before = await driver.snapshot();
  const box = await gallery.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.25, {
    steps: 5,
  });
  // Capture/reset in the renderer at trusted release, before a slow driver can
  // observe a completed animation. This deterministically tests the old race.
  await page.evaluate((unsafeReset) => {
    window.addEventListener(
      "pointerup",
      () =>
        queueMicrotask(() => {
          const el = document.querySelector(".catalogue");
          window.__zoomResetProbe = {
            releaseTop: el.scrollTop,
            coastingAtRelease: el.classList.contains("is-pan-coasting"),
          };
          if (unsafeReset) {
            el.scrollLeft = 0;
            el.scrollTop = 0;
            window.__zoomResetProbe.immediateResetTop = el.scrollTop;
          }
        }),
      { once: true },
    );
  }, legacy);
  await page.mouse.up();
  await page.keyboard.up("Space");
  result.release = await page.evaluate(() => window.__zoomResetProbe);
  assert.equal(
    result.release.coastingAtRelease,
    true,
    "The positive control must release a real active coast",
  );
  if (legacy) {
    await expect(gallery).not.toHaveClass(/is-pan-coasting/);
  } else {
    result.reset = await resetCanvasForMeasurement(gallery);
  }
  result.after = await gallery.evaluate((el) => ({
    top: el.scrollTop,
    left: el.scrollLeft,
    coasting: el.classList.contains("is-pan-coasting"),
    firstRow: !!el.querySelector('.virtual-row[data-row="0"] .portrait-photo'),
  }));
  assert.equal(
    result.after.top,
    0,
    "A geometry reset must stay at the origin after momentum settles",
  );
  assert.equal(result.after.left, 0);
  assert.equal(result.after.coasting, false);
  assert.equal(result.after.firstRow, true);
  const after = await driver.snapshot();
  assert.deepEqual(after.portraits, before.portraits);
  assert.deepEqual(after.sections, before.sections);
  await page.screenshot({ path: join(root, "settled-origin.png") });
  await driver.stop();
  result.integrity = integrity(dataRoot);
  driver = make("restart");
  await driver.start(false);
  assert.deepEqual((await driver.snapshot()).portraits, before.portraits);
  await driver.stop();
  result.restartPreserved = true;
  result.status = "PASS";
} catch (error) {
  result.status = "FAIL";
  result.error = String(error.stack ?? error);
  await driver?.capture(error);
  process.exitCode = 1;
} finally {
  if (driver?.child?.exitCode === null && driver.child.signalCode === null)
    await driver.stop(true);
  await atomic(join(root, "result.json"), result);
  await writeFile(join(root, "events.json"), JSON.stringify(events, null, 2));
  await unlink(join(base, "controller.lock"));
}
console.log(JSON.stringify(result));
