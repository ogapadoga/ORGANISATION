import { nativeInteractionSession } from "./native-interaction-session.mjs";
import { verifyPage } from "./verification-session.mjs";
import { chromium, expect } from "@playwright/test";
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
} = await nativeInteractionSession("gallery-wall");
const report = {
  status: "PENDING",
  root,
  executable,
  checks: [],
  errors: [],
};
let child;
let browser;

async function launch(seed = true) {
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...browserEnv,
      ...(seed ? { ORGANISATION_V3_SEED: "50" } : {}),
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
  page.on("pageerror", (error) => report.errors.push(String(error)));
  try {
    await page.getByRole("button", { name: "Gallery Wall" }).waitFor();
  } catch (error) {
    await page.screenshot({
      path: "evidence/stabilization/gallery-wall-launch-failure.png",
    });
    report.launchText = (await page.locator("body").innerText()).slice(0, 600);
    throw error;
  }
  return page;
}

async function close() {
  await browser?.close();
  browser = undefined;
  if (child?.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
}

/** Screen gap between the first two photos and the opacity of the first name. */
function wallMetrics(page) {
  return page.evaluate(() => {
    const photos = [
      ...document.querySelectorAll(
        ".section:not([hidden]) .virtual-row .portrait-photo",
      ),
    ].slice(0, 2);
    const [a, b] = photos.map((photo) => photo.getBoundingClientRect());
    const name = document.querySelector(
      ".section:not([hidden]) .portrait-name",
    );
    const scale = Number(
      document.querySelector(".catalogue")?.dataset.zoomScale || 1,
    );
    return {
      gap: b.left - a.right,
      scale,
      nameOpacity: Number(getComputedStyle(name).opacity),
      tagsShown: [...document.querySelectorAll(".catalogue .card-tags")].some(
        (tags) => getComputedStyle(tags).display !== "none",
      ),
    };
  });
}

try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence/stabilization", { recursive: true });
  let page = await launch();
  const gallery = page.locator(".catalogue");
  await expect(gallery).toHaveClass(/display-cards/);
  const cards = await wallMetrics(page);
  await page.getByRole("button", { name: "Gallery Wall" }).click();
  await expect(gallery).toHaveClass(/display-wall/);
  await page.waitForTimeout(500);
  const wall = await wallMetrics(page);
  assert.ok(
    Math.abs(wall.gap - 2 * wall.scale) < 1,
    `wall gap ${wall.gap} at scale ${wall.scale}`,
  );
  assert.ok(wall.gap < cards.gap, "the wall is tighter than the cards");
  assert.equal(wall.nameOpacity, 0);
  assert.equal(wall.tagsShown, false);
  const first = page.locator(".section:not([hidden]) .portrait").first();
  // Retry the hover in case the home view is still settling after the toggle.
  await expect(async () => {
    await first.hover();
    await expect(first.locator(".portrait-name")).toHaveCSS("opacity", "1", {
      timeout: 1000,
    });
  }).toPass();
  report.cards = cards;
  report.wall = wall;
  report.checks.push("tight gap", "names hidden", "name on hover");
  await page.mouse.move(2, 2);
  await page.screenshot({
    path: "evidence/stabilization/gallery-wall-all-light.png",
  });
  await page.getByRole("switch", { name: "Dark mode" }).click();
  await page.waitForTimeout(400);
  await page.mouse.move(2, 2);
  await page.screenshot({
    path: "evidence/stabilization/gallery-wall-all-dark.png",
  });
  await page.getByRole("switch", { name: "Dark mode" }).click();
  report.checks.push("both themes captured");
  await page.getByRole("button", { name: "Powder", exact: true }).click();
  await expect(
    page.getByRole("region").and(page.locator(".section")),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  await expect(
    page.getByRole("button", { name: "Gallery Wall" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600);
  await page.screenshot({
    path: "evidence/stabilization/gallery-wall-focus-zen.png",
  });
  report.checks.push("focused Zen wall");
  // Five photos per row in a focused wall fill the width like a contact sheet.
  await page.keyboard.press("Escape");
  await expect(page.locator(".editorial-gallery")).not.toHaveClass(/zen-mode/);
  await page
    .getByRole("button", { name: "Section actions for Powder" })
    .click();
  await page
    .getByRole("spinbutton", { name: "Photos per row for Powder" })
    .fill("5");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reset view" }).first().click();
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  await page.getByRole("button", { name: "Reset view" }).last().click();
  await page.waitForTimeout(800);
  await expect(
    page.locator(".section:not([hidden]) .virtual-grid"),
  ).toHaveAttribute("data-columns", "5");
  // The five chosen photos span the focused window width.
  const fill = await page.evaluate(() => {
    const photos = [
      ...document.querySelectorAll(
        ".section:not([hidden]) .virtual-row:first-child .portrait-photo",
      ),
    ].map((photo) => photo.getBoundingClientRect());
    const canvas = document.querySelector(".catalogue").getBoundingClientRect();
    return {
      span: photos.at(-1).right - photos[0].left,
      canvas: canvas.width,
    };
  });
  report.fill = fill;
  await page.screenshot({
    path: "evidence/stabilization/gallery-wall-focus-five.png",
  });
  assert.ok(
    fill.span > fill.canvas * 0.85,
    `five photos span ${fill.span}px of ${fill.canvas}px`,
  );
  await page.screenshot({
    path: "evidence/stabilization/gallery-wall-focus-five.png",
  });
  report.checks.push("focused five-per-row wall");
  await page.keyboard.press("Escape");
  await expect(page.locator(".editorial-gallery")).not.toHaveClass(/zen-mode/);
  // Let the settings writer flush before restarting.
  await page.waitForTimeout(1500);
  await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
  await close();
  page = await launch(false);
  await expect(page.locator(".catalogue")).toHaveClass(/display-wall/);
  report.checks.push("saved setting accepted natively and restored");
  await page.getByRole("button", { name: "Gallery Wall" }).click();
  await expect(page.locator(".catalogue")).toHaveClass(/display-cards/);
  report.checks.push("back to cards");
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  await close();
  await writeFile(
    "evidence/stabilization/gallery-wall-native.json",
    JSON.stringify(report, null, 2),
  );
}

console.log(JSON.stringify(report, null, 2));
