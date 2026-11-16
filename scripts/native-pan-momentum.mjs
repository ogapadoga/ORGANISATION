import { nativeInteractionSession } from "./native-interaction-session.mjs";
import { verifyPage } from "./verification-session.mjs";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const {
  root,
  port,
  executable,
  env: browserEnv,
  marker,
} = await nativeInteractionSession("pan-momentum");
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const snapshot = () =>
  page.evaluate(() => window.__TAURI_INTERNALS__.invoke("load_catalogue"));
const position = () =>
  page.locator(".catalogue").evaluate((el) => ({
    x: el.scrollLeft - Number(el.dataset.panOriginX || 0),
    y: el.scrollTop - Number(el.dataset.panOriginY || 0),
    scale: Number(el.dataset.zoomScale),
    coasting: el.classList.contains("is-pan-coasting"),
  }));
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
async function point() {
  const b = await page.locator(".catalogue").boundingBox();
  assert.ok(b);
  return { x: b.x + b.width * 0.5, y: b.y + b.height * 0.5 };
}
async function flick(pause = false, dx = 130, dy = 90) {
  const p = await point();
  // Capture the release and its entire animation inside the renderer. A later
  // driver read can arrive after correct coasting has already finished.
  await page.locator(".catalogue").evaluate(
    (el, compact) => {
      const gesture = { inputs: [], released: null, traceDone: null, compact };
      window.__organisationPanGesture = gesture;
      const record = (event) => {
        gesture.inputs.push({
          type: event.type,
          x: event.clientX,
          y: event.clientY,
          time: performance.now(),
          trusted: event.isTrusted,
        });
      };
      const release = (event) => {
        window.removeEventListener("pointermove", record);
        record(event);
        gesture.released = {
          x: el.scrollLeft - Number(el.dataset.panOriginX || 0),
          y: el.scrollTop - Number(el.dataset.panOriginY || 0),
          scale: Number(el.dataset.zoomScale),
          coasting: el.classList.contains("is-pan-coasting"),
          sampledAt: performance.now(),
        };
        gesture.traceDone = new Promise((done) => {
          const samples = [];
          const frame = (time) => {
            samples.push({ time, x: el.scrollLeft, y: el.scrollTop });
            if (
              !el.classList.contains("is-pan-coasting") ||
              samples.length >= 200
            )
              done(samples);
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
      };
      window.addEventListener("pointermove", record);
      window.addEventListener("pointerup", release, { once: true });
    },
    dx === 0 && dy === 100,
  );
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(p.x - dx, p.y - dy, { steps: 8 });
  if (pause) await page.waitForTimeout(130);
  await page.mouse.up();
  await page.keyboard.up("Space");
  // Native regression seam: delay observation, never the gesture or app state.
  const observationDelay = Number(
    process.env.ORGANISATION_PAN_OBSERVATION_DELAY_MS ?? 0,
  );
  assert.ok(
    Number.isInteger(observationDelay) &&
      observationDelay >= 0 &&
      observationDelay <= 5000,
  );
  if (dx === 0 && dy === 100 && observationDelay)
    await page.waitForTimeout(observationDelay);
  const observed = await position();
  const captured = await page.evaluate(() => {
    const gesture = window.__organisationPanGesture;
    return { released: gesture.released, inputs: gesture.inputs };
  });
  assert.ok(captured.released, "The trusted pointer release must be observed");
  assert.ok(
    captured.inputs.some(
      (event) => event.type === "pointerup" && event.trusted,
    ),
  );
  report.flicks ??= [];
  report.flicks.push({
    pause,
    dx,
    dy,
    observationDelay,
    observed,
    ...captured,
  });
  return captured.released;
}
async function trace() {
  return page.evaluate(() => {
    const gesture = window.__organisationPanGesture;
    if (!gesture?.traceDone)
      throw new Error("No captured pointer-release trace");
    return gesture.traceDone;
  });
}
async function size(value) {
  const visibleSize = Math.round((await position()).scale * 72);
  await expect
    .poll(async () => Number((await snapshot()).settings.portrait_size))
    .toBe(visibleSize);
  await page.evaluate(
    (value) =>
      window.__TAURI_INTERNALS__.invoke("save_settings", {
        sections: [],
        values: { portrait_size: value },
      }),
    value,
  );
  await page.reload();
  await page.getByRole("button", { name: "Reset view", exact: true }).waitFor();
  await expect(page.locator(".catalogue")).toHaveAttribute(
    "data-zoom-scale",
    String(value / 72),
  );
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...browserEnv,
      ORGANISATION_V3_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        browserEnv.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      if (ready) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Reset view", exact: true }).waitFor();
  const beforeData = await snapshot();
  await size(240);
  await page.locator(".catalogue").evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX || 0) + 600;
    el.scrollTop = Number(el.dataset.panOriginY || 0) + 600;
  });
  await settle();
  const released = await flick(),
    samples = await trace(),
    stopped = await position();
  report.motion = { released, stopped, samples };
  assert.ok(samples.length > 5, "Flick should keep sliding for several frames");
  assert.ok(
    stopped.x > released.x + 25 && stopped.y > released.y + 15,
    "The whole canvas should continue in the throw direction",
  );
  assert.equal(stopped.coasting, false);
  assert.equal(stopped.scale, released.scale);
  const averageSpeed = (frames) => {
    const first = frames[0],
      last = frames.at(-1);
    assert.ok(last.time > first.time, "A speed window needs elapsed time");
    return (last.x - first.x) / (last.time - first.time);
  };
  assert.ok(
    averageSpeed(samples.slice(-4)) < averageSpeed(samples.slice(0, 4)),
  );
  assert.equal(await page.getByRole("dialog").count(), 0);
  report.motion = { released, stopped, samples };
  report.checks.push(
    "Fast Space flick continues in both axes after mouse/Space release, decelerates and stops without resizing or opening a card",
  );
  const paused = await flick(true);
  await page.waitForTimeout(200);
  const pauseEnd = await position();
  assert.equal(pauseEnd.x, paused.x);
  assert.equal(pauseEnd.y, paused.y);
  report.checks.push("Pausing before release does not throw the canvas");
  await flick();
  await page.getByRole("button", { name: "Reset view", exact: true }).click();
  await page.waitForTimeout(250);
  const reset = await position();
  assert.equal(reset.x, 0);
  assert.equal(reset.y, 0);
  assert.equal(reset.coasting, false);
  report.checks.push(
    "Reset view interrupts the slide and remains at the top-left",
  );
  await flick();
  const p = await point();
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  const caught = await position();
  await page.waitForTimeout(200);
  const held = await position();
  assert.equal(held.x, caught.x);
  assert.equal(held.y, caught.y);
  await page.mouse.up();
  await page.keyboard.up("Space");
  report.checks.push("A new grab catches a moving canvas immediately");
  await flick();
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await settle();
  const zoomed = await position();
  await page.waitForTimeout(200);
  const zoomEnd = await position();
  assert.equal(zoomEnd.coasting, false);
  assert.equal(zoomEnd.x, zoomed.x);
  assert.equal(zoomEnd.y, zoomed.y);
  report.checks.push(
    "Wheel zoom stops momentum before applying its anchored scale",
  );
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await expect
    .poll(async () => Number((await snapshot()).settings.portrait_size))
    .toBe(72);
  await size(240);
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".app")).toHaveClass(/zen-mode/);
  await page.locator(".catalogue").evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX) + 600;
    el.scrollTop = Number(el.dataset.panOriginY) + 600;
  });
  await settle();
  const zenReleased = await flick(),
    zenSamples = await trace(),
    zenEnd = await position();
  assert.ok(zenSamples.length > 3);
  assert.ok(zenEnd.y > zenReleased.y + 10);
  await page.getByRole("button", { name: "Exit Zen Mode" }).click();
  await expect(page.locator(".app")).not.toHaveClass(/zen-mode/);
  report.checks.push(
    "Focused category and Zen use the same whole-field momentum",
  );
  await size(72);
  await page.getByRole("button", { name: "ALL", exact: true }).click();
  const compactStart = await page
    .locator(".section:not([hidden])")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  const compactReleased = await flick(false, 0, 100);
  const compactTrace = await trace();
  report.compact = {
    start: compactStart,
    released: compactReleased,
    stopped: await position(),
    trace: compactTrace,
  };
  const compactInner = await page
    .locator(".section:not([hidden]) .section-scroll")
    .evaluateAll((els) => els.map((el) => el.scrollTop));
  const compactEnd = await page
    .locator(".section:not([hidden])")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  await page.screenshot({ path: "evidence/pan-momentum-native.png" });
  assert.equal(compactEnd.length, 3);
  assert.deepEqual(compactInner, [0, 0, 0]);
  assert.ok((await position()).y > compactReleased.y + 10);
  const shifts = compactEnd.map((top, i) => compactStart[i] - top);
  assert.ok(shifts.every((delta) => delta > 120));
  assert.ok(Math.max(...shifts) - Math.min(...shifts) < 1);
  report.checks.push(
    "At compact density all three columns coast by the same canvas displacement while their inner scroll positions remain zero",
  );
  assert.deepEqual((await snapshot()).portraits, beforeData.portraits);
  assert.deepEqual((await snapshot()).sections, beforeData.sections);
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/pan-momentum-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        ...report,
        motion: report.motion
          ? {
              released: report.motion.released,
              stopped: report.motion.stopped,
              frames: report.motion.samples.length,
            }
          : undefined,
      },
      null,
      2,
    ),
  );
}
