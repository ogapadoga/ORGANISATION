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
} = await nativeInteractionSession("scrubby-zoom");
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
async function start(seed = false) {
  const environment = { ...browserEnv };
  delete environment.ORGANISATION_V3_SEED;
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...environment,

      ...(seed ? { ORGANISATION_V3_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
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
  assert.ok(ready, "Native app failed to start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Zoom tool", exact: true }).waitFor();
}
async function stop() {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await new Promise((done) => setTimeout(done, 1000));
}
const snapshot = () =>
  page.evaluate(() => window.__TAURI_INTERNALS__.invoke("load_catalogue"));
const scale = async () =>
  Number(await page.locator(".catalogue").getAttribute("data-zoom-scale"));
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
async function point() {
  const box = await page.locator(".catalogue").boundingBox();
  assert.ok(box);
  // Reset can now show a small centred roster. Anchor to visible content,
  // rather than a point in the surrounding empty frame that hits a pan limit.
  const plane = await page.locator(".catalogue-plane").boundingBox();
  assert.ok(plane);
  return {
    x:
      (Math.max(box.x, plane.x) +
        Math.min(box.x + box.width - 14, plane.x + plane.width)) /
      2,
    y:
      (Math.max(box.y, plane.y) +
        Math.min(box.y + box.height - 14, plane.y + plane.height)) /
      2,
  };
}
async function measure(p) {
  return page.locator(".catalogue").evaluate((el, p) => {
    const scale = Number(el.dataset.zoomScale),
      plane = el.querySelector(".catalogue-plane").getBoundingClientRect();
    const section = el
      .querySelector(".section:not([hidden])")
      .getBoundingClientRect();
    return {
      scale,
      worldX: (p.x - plane.left) / scale,
      worldY: (p.y - plane.top) / scale,
      sectionWidth: section.width,
      scrollLeft: el.scrollLeft - Number(el.dataset.panOriginX || 0),
      scrollTop: el.scrollTop - Number(el.dataset.panOriginY || 0),
      columns: el.querySelector(".virtual-grid").getAttribute("data-columns"),
    };
  }, p);
}
function anchored(before, after) {
  assert.ok(
    Math.abs(after.worldX - before.worldX) < 2,
    `X drift: ${after.worldX - before.worldX}`,
  );
  assert.ok(
    Math.abs(after.worldY - before.worldY) < 2,
    `Y drift: ${after.worldY - before.worldY}`,
  );
  assert.equal(after.columns, before.columns);
  assert.ok(
    Math.abs(
      after.sectionWidth / before.sectionWidth - after.scale / before.scale,
    ) < 0.01,
  );
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  await start(true);
  // Wait for the initial fit and its coalesced settings write before injecting a saved zoom.
  await page.waitForTimeout(500);
  const beforeData = await snapshot();
  await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("save_settings", {
      sections: [],
      values: { portrait_size: 240 },
    }),
  );
  await page.reload();
  await page.getByRole("button", { name: "Zoom tool", exact: true }).click();
  await expect(page.locator(".catalogue")).toHaveClass(/is-zoom-tool/);
  await page.locator(".catalogue").evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX || 0) + 350;
    el.scrollTop = Number(el.dataset.panOriginY || 0) + 300;
  });
  await settle();
  const p = await point(),
    before = await measure(p);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 100, p.y, { steps: 12 });
  await expect.poll(scale).toBe(Math.round(240 * Math.exp(100 / 240)) / 72);
  await settle();
  const enlarged = await measure(p);
  assert.ok(enlarged.scale > before.scale);
  anchored(before, enlarged);
  await page.mouse.move(p.x, p.y, { steps: 12 });
  await expect.poll(scale).toBe(before.scale);
  await settle();
  const reversed = await measure(p);
  report.anchor = { before, enlarged, reversed };
  assert.equal(reversed.scale, before.scale);
  anchored(before, reversed);
  await page.mouse.move(p.x - 80, p.y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(scale).toBe(Math.round(240 * Math.exp(-80 / 240)) / 72);
  await settle();
  const smaller = await measure(p);
  assert.ok(smaller.scale < before.scale);
  anchored(before, smaller);
  await expect(page.locator(".catalogue")).not.toHaveClass(/is-scrub-dragging/);
  assert.equal(await page.getByRole("dialog").count(), 0);
  report.anchor = { before, enlarged, reversed, smaller };
  report.checks.push(
    "Right drag zooms in, left drag zooms out; reversal, fixed click anchor, whole-column scaling and unchanged grid columns",
  );
  const panBefore = await measure(p);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(p.x - 50, p.y - 70, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  const panAfter = await measure(p);
  assert.equal(panAfter.scale, panBefore.scale);
  assert.ok(panAfter.scrollLeft > panBefore.scrollLeft + 30);
  assert.ok(panAfter.scrollTop > panBefore.scrollTop + 50);
  report.checks.push(
    "Space overrides the selected zoom tool to pan the whole field without resizing",
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Zoom tool", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Reset view", exact: true }).click();
  const reset = await measure(p);
  assert.equal(reset.scrollTop, 0);
  assert.equal(reset.scrollLeft, 0);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await expect.poll(scale).toBeGreaterThan(reset.scale);
  report.checks.push(
    "Escape exits tool, Reset view still works and Ctrl-wheel zoom remains available",
  );
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await page
    .locator(".zen-actions")
    .getByRole("button", { name: "Zoom tool", exact: true })
    .click();
  const zenPoint = await point(),
    zenBefore = await measure(zenPoint);
  await page.mouse.move(zenPoint.x, zenPoint.y);
  await page.mouse.down();
  await page.mouse.move(zenPoint.x + 70, zenPoint.y, { steps: 8 });
  await page.mouse.up();
  await settle();
  const zenAfter = await measure(zenPoint);
  assert.ok(zenAfter.scale > zenBefore.scale);
  anchored(zenBefore, zenAfter);
  await page.screenshot({ path: "evidence/scrubby-zoom-native.png" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  await page.getByRole("button", { name: "Exit Zen Mode" }).click();
  report.checks.push(
    "Full-width focus and Zen support the same anchored gesture; Escape exits zoom before Zen",
  );
  const final = await snapshot();
  assert.deepEqual(final.portraits, beforeData.portraits);
  assert.deepEqual(final.sections, beforeData.sections);
  // Give the existing coalesced preference writer time to finish before restart.
  await expect
    .poll(async () => (await snapshot()).settings.portrait_size)
    .toBe(Math.round(zenAfter.scale * 72));
  await stop();
  await start();
  assert.deepEqual((await snapshot()).portraits, beforeData.portraits);
  assert.equal(
    (await snapshot()).settings.portrait_size,
    final.settings.portrait_size,
  );
  await expect(
    page.getByRole("button", { name: "Zoom tool", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  report.checks.push(
    "Final zoom persists across restart; tool starts inactive; portrait/section records unchanged",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/scrubby-zoom-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
