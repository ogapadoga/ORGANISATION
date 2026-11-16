import { nativeInteractionSession } from "./native-interaction-session.mjs";
import { verifyPage } from "./verification-session.mjs";
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const {
  root,
  port,
  executable,
  env: browserEnv,
  marker,
} = await nativeInteractionSession("zoom-stability");
const report = { status: "PENDING", root };
let child;
let browser;
try {
  await mkdir(root, { recursive: true });
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...browserEnv,
      ORGANISATION_V3_SEED: "50",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        browserEnv.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS,
    },
  });
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      if (ready) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready, "The native app did not start in time");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  await page.getByRole("button", { name: "Blush", exact: true }).waitFor();
  const result = await page.locator(".catalogue").evaluate(async (gallery) => {
    const plane = gallery.querySelector(".catalogue-plane");
    if (!plane) throw new Error("Catalogue plane is unavailable");
    const rect = gallery.getBoundingClientRect();
    const pointer = {
      x: rect.left + rect.width * 0.35,
      y: rect.top + rect.height * 0.45,
    };
    const measure = () => {
      const planeRect = plane.getBoundingClientRect();
      const scale = Number(gallery.getAttribute("data-zoom-scale"));
      return {
        scale,
        worldX: (pointer.x - planeRect.left) / scale,
        worldY: (pointer.y - planeRect.top) / scale,
        scrollLeft: gallery.scrollLeft,
        scrollTop: gallery.scrollTop,
      };
    };
    const before = measure();
    for (let step = 0; step < 9; step += 1) {
      gallery.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: -120,
          clientX: pointer.x,
          clientY: pointer.y,
        }),
      );
    }
    await new Promise((done) => setTimeout(done, 200));
    const after = measure();
    for (let step = 0; step < 9; step += 1) {
      gallery.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: 120,
          clientX: pointer.x,
          clientY: pointer.y,
        }),
      );
    }
    await new Promise((done) => setTimeout(done, 200));
    return { before, after, back: measure(), pointer };
  });
  report.result = result;
  report.drift = {
    x: result.after.worldX - result.before.worldX,
    y: result.after.worldY - result.before.worldY,
    backX: result.back.worldX - result.before.worldX,
    backY: result.back.worldY - result.before.worldY,
  };
  assert.ok(result.after.scale > result.before.scale);
  assert.ok(
    Math.abs(report.drift.x) < 5 && Math.abs(report.drift.y) < 5,
    JSON.stringify(report.drift),
  );
  assert.ok(result.back.scale < result.after.scale);
  assert.ok(
    Math.abs(report.drift.backX) < 5 && Math.abs(report.drift.backY) < 5,
    JSON.stringify(report.drift),
  );
  report.status = "PASS";
  console.log(
    "PASS rapid zoom in and out keeps the same canvas point under the pointer",
  );
} catch (error) {
  report.status = "FAIL";
  report.error = String(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null && !child.killed) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await mkdir("evidence", { recursive: true });
  await writeFile(
    "evidence/zoom-stability-native.json",
    JSON.stringify(report, null, 2),
  );
}
