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
} = await nativeInteractionSession("pan-runway");
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const snapshot = () =>
  page.evaluate(() => window.__TAURI_INTERNALS__.invoke("load_catalogue"));
const gallery = () => page.locator(".catalogue");
const grid = () =>
  gallery().evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      image: style.backgroundImage,
      size: style.backgroundSize,
      position: style.backgroundPosition,
      attachment: style.backgroundAttachment,
    };
  });
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
const reset = async () => {
  const zen = await page.locator(".app.zen-mode").count();
  await page
    .locator(zen ? ".zen-actions" : ".masthead")
    .getByRole("button", { name: "Reset view", exact: true })
    .click();
  await expect(async () => {
    const g = await position();
    assert.ok(Math.abs(g.planeX - 16) < 1);
    assert.ok(Math.abs(g.planeY - 16) < 1);
    assert.ok(g.planeRight <= g.width - 15);
  }).toPass({ timeout: 5000 });
};
const position = () =>
  gallery().evaluate((el) => {
    const plane = el.querySelector(".catalogue-plane").getBoundingClientRect();
    const viewport = el.getBoundingClientRect();
    return {
      x: el.scrollLeft - Number(el.dataset.panOriginX),
      y: el.scrollTop - Number(el.dataset.panOriginY),
      runwayX: Number(el.dataset.panOriginX),
      runwayY: Number(el.dataset.panOriginY),
      width: el.clientWidth,
      height: el.clientHeight,
      planeX: plane.left - viewport.left,
      planeY: plane.top - viewport.top,
      planeRight: plane.right - viewport.left,
      planeBottom: plane.bottom - viewport.top,
      coasting: el.classList.contains("is-pan-coasting"),
      columns: [
        ...el.querySelectorAll(".section:not([hidden]) .virtual-grid"),
      ].map((grid) => grid.dataset.columns),
      inner: [
        ...el.querySelectorAll(".section:not([hidden]) .section-scroll"),
      ].map((scroller) => scroller.scrollTop),
    };
  });
async function flick(dx, dy, pause = false) {
  const box = await gallery().boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.waitForTimeout(35);
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  if (pause) await page.waitForTimeout(130);
  await page.mouse.up();
  await page.keyboard.up("Space");
  return position();
}
async function coast() {
  await expect.poll(async () => (await position()).coasting).toBe(false);
  return position();
}
async function size(value) {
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
  await settle();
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
  await page.waitForTimeout(500);
  const before = await snapshot();
  await size(72);
  const initial = await position();
  const photoSpacing = () =>
    gallery().evaluate((el) => {
      const photos = el
        .querySelector(".virtual-row")
        .querySelectorAll(".portrait-photo");
      const first = photos[0].getBoundingClientRect(),
        second = photos[1].getBoundingClientRect();
      return {
        horizontalGap: second.left - first.right,
        scale: Number(el.dataset.zoomScale),
        nameTopPadding: parseFloat(
          getComputedStyle(el.querySelector(".portrait-name")).paddingTop,
        ),
      };
    });
  report.spacing = { fit: await photoSpacing() };
  assert.ok(Math.abs(report.spacing.fit.horizontalGap - 8) < 0.2);
  assert.ok(Math.abs(report.spacing.fit.nameTopPadding - 2.4) < 0.05);
  const fixedGrid = await grid();
  const gridColour = await gallery().evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--catalogue-grid)";
    el.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  assert.equal(fixedGrid.image.split(gridColour).length - 1, 2);
  assert.equal(fixedGrid.size, "48px 48px, 48px 48px");
  assert.equal(fixedGrid.position, "0px 0px, 0px 0px");
  assert.equal(fixedGrid.attachment, "scroll, scroll");
  report.grid = fixedGrid;
  assert.equal(initial.x, 0);
  assert.equal(initial.y, 0);
  assert.ok(
    Math.abs(initial.planeX - 16) < 1 && Math.abs(initial.planeY - 16) < 1,
  );
  assert.ok(
    initial.runwayX >= 0 &&
      initial.runwayX <= 48 &&
      initial.runwayY >= 0 &&
      initial.runwayY <= 48,
  );
  report.checks.push(
    "Normal opening uses the compact 16px inset with at most one grid square of extra leading travel",
  );
  const released = await flick(120, 100),
    stopped = await coast();
  assert.ok(
    stopped.x >= -stopped.runwayX - 1 && stopped.y >= -stopped.runwayY - 1,
    JSON.stringify({ released, stopped }),
  );
  assert.deepEqual(stopped.inner, [0, 0, 0]);
  assert.deepEqual(stopped.columns, initial.columns);
  assert.equal(await page.getByRole("dialog").count(), 0);
  report.motion = { released, stopped };
  assert.deepEqual(await grid(), fixedGrid);
  report.checks.push(
    "A throw towards the top/left stops at the bounded canvas edge while rows and inner scroll positions remain unchanged",
  );
  await reset();
  const section = page
    .locator(".section:not([hidden]) .section-scroll")
    .first();
  const box = await section.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await position()).y).toBeGreaterThan(0);
  assert.deepEqual((await position()).inner, [0, 0, 0]);
  report.checks.push(
    "Ordinary wheel scrolling moves the entire canvas at original zoom and leaves all inner column offsets at zero",
  );
  await reset();
  await gallery().evaluate((el) => {
    el.scrollTop =
      Number(el.dataset.panOriginY) +
      el.querySelector(".catalogue-plane").offsetHeight;
  });
  const bottom = await position();
  await flick(0, -100);
  const beyondBottom = await coast();
  assert.ok(beyondBottom.y <= bottom.y + 1);
  assert.ok(beyondBottom.planeBottom > 0);
  assert.deepEqual(beyondBottom.inner, bottom.inner);
  report.checks.push(
    "At the lower boundary another throw cannot lose the roster into empty space",
  );
  await reset();
  assert.deepEqual((await position()).inner, [0, 0, 0]);
  assert.equal((await position()).x, 0);
  assert.equal((await position()).y, 0);
  await flick(100, 80, true);
  await page.screenshot({ path: "evidence/pan-runway-native.png" });
  await page.screenshot({ path: "evidence/canvas-grid-native.png" });
  await size(240);
  await gallery().evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX) + 400;
    el.scrollTop = Number(el.dataset.panOriginY) + 400;
  });
  await settle();
  const view = await gallery().boundingBox();
  const point = { x: view.x + 250, y: view.y + 230 };
  const anchor = () =>
    gallery().evaluate((el, point) => {
      const plane = el
          .querySelector(".catalogue-plane")
          .getBoundingClientRect(),
        scale = Number(el.dataset.zoomScale);
      return {
        x: (point.x - plane.left) / scale,
        y: (point.y - plane.top) / scale,
        columns: el.querySelector(".virtual-grid").dataset.columns,
      };
    }, point);
  const anchorBefore = await anchor();
  await page.mouse.move(point.x, point.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await settle();
  const anchorAfter = await anchor();
  report.spacing.zoomed = await photoSpacing();
  assert.ok(
    Math.abs(
      report.spacing.zoomed.horizontalGap / report.spacing.zoomed.scale - 8,
    ) < 0.2,
  );
  assert.ok(
    Math.abs(anchorBefore.x - anchorAfter.x) < 1 &&
      Math.abs(anchorBefore.y - anchorAfter.y) < 1,
    JSON.stringify({ anchorBefore, anchorAfter }),
  );
  assert.equal(anchorBefore.columns, anchorAfter.columns);
  assert.deepEqual(await grid(), fixedGrid);
  report.checks.push(
    "Zoom remains anchored at an interior canvas point and never reflows thumbnail rows",
  );
  await gallery().evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    el.scrollTop = el.scrollHeight;
  });
  const farEdge = await gallery().evaluate((el) => {
    const plane = el.querySelector(".catalogue-plane").getBoundingClientRect(),
      viewport = el.getBoundingClientRect();
    return {
      right: plane.right - viewport.left,
      bottom: plane.bottom - viewport.top,
    };
  });
  assert.ok(farEdge.right > 0 && farEdge.bottom > 0, JSON.stringify(farEdge));
  await reset();
  assert.equal((await position()).x, 0);
  assert.equal((await position()).y, 0);
  report.checks.push(
    "Enlarged canvas remains reachable at its right/bottom limits and Reset reframes the full roster",
  );
  await page.getByRole("button", { name: "Collections", exact: true }).click();
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await page.getByRole("button", { name: "Catalogue", exact: true }).click();
  await settle();
  assert.equal((await position()).x, 0);
  assert.equal((await position()).y, 0);
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".app.zen-mode")).toBeVisible();
  await settle();
  await reset();
  await flick(110, 80);
  const zenEnd = await coast();
  assert.ok(zenEnd.x >= -zenEnd.runwayX - 1 && zenEnd.y >= -zenEnd.runwayY - 1);
  await reset();
  assert.equal((await position()).x, 0);
  assert.equal((await position()).y, 0);
  await page.getByRole("button", { name: "Exit Zen Mode" }).click();
  assert.deepEqual(await grid(), fixedGrid);
  report.checks.push(
    "Token-coloured grid with 48px squares remains stationary during pan, momentum, zoom, Reset view, navigation and Zen",
  );
  for (const selector of [
    ".archive-rail",
    ".masthead",
    ".footer",
    ".section:not([hidden])",
  ])
    assert.equal(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundImage),
      "none",
    );
  report.checks.push(
    "Grid is scoped to the photo canvas, leaving header, sidebar, footer and column backgrounds unchanged",
  );
  report.checks.push(
    "Room return initializes the canvas correctly; focused categories and Zen retain bounded travel and fitted Reset",
  );
  const after = await snapshot();
  assert.deepEqual(after.portraits, before.portraits);
  assert.deepEqual(after.sections, before.sections);
  assert.deepEqual(report.errors, []);
  report.checks.push(
    "All 1,000 fixture portraits, names, photos and folder metadata stay unchanged with no page errors",
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/pan-runway-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
