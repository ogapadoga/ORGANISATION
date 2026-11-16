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
} = await nativeInteractionSession("momentum-panel");
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const snapshot = () =>
  page.evaluate(() => window.__TAURI_INTERNALS__.invoke("load_catalogue"));
const panel = () => page.getByRole("region", { name: "Momentum Pan settings" });
async function launch(seed = false) {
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
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Reset view", exact: true }).waitFor();
}
async function toggleMomentum() {
  const button = page.getByRole("button", {
    name: "Momentum Pan",
    exact: true,
  });
  if (!(await button.isVisible()))
    await page.locator(".v2-tool-menu summary").click();
  await button.click();
}
async function shutdown() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await new Promise((done) => setTimeout(done, 1000));
}
async function slider(name, value) {
  const control = panel().getByRole("slider", { name, exact: true });
  await control.focus();
  await page.keyboard.press("Home");
  const min = Number(await control.getAttribute("min")),
    step = Number(await control.getAttribute("step"));
  for (let n = min; n < value; n += step)
    await page.keyboard.press("ArrowRight");
  await expect(control).toHaveValue(String(value));
}
async function motion() {
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator(".catalogue").evaluate((el) => {
    el.scrollTop = Number(el.dataset.panOriginY || 0) + 600;
    el.scrollLeft = Number(el.dataset.panOriginX || 0);
  });
  const box = await page.locator(".catalogue").boundingBox();
  assert.ok(box);
  const x = box.x + 200,
    y = box.y + 250;
  await page.mouse.move(x, y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.waitForTimeout(40);
  await page.mouse.move(x, y - 80);
  await page.mouse.up();
  await page.keyboard.up("Space");
  const released = await page
    .locator(".catalogue")
    .evaluate((el) => el.scrollTop - Number(el.dataset.panOriginY || 0));
  return page
    .locator(".catalogue")
    .evaluate(async (el) => {
      const samples = [];
      await new Promise((done) => {
        const frame = (time) => {
          samples.push({
            time,
            y: el.scrollTop - Number(el.dataset.panOriginY || 0),
          });
          if (
            !el.classList.contains("is-pan-coasting") ||
            samples.length >= 250
          )
            done();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      return {
        stopped: el.scrollTop - Number(el.dataset.panOriginY || 0),
        frames: samples.length,
        samples,
      };
    })
    .then((result) => ({
      ...result,
      released,
      travel: result.stopped - released,
    }));
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  await launch(true);
  await page.waitForTimeout(500);
  const before = await snapshot();
  await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("save_settings", {
      sections: [],
      values: { portrait_size: 240 },
    }),
  );
  await page.reload();
  await toggleMomentum();
  await expect(panel()).toBeVisible();
  await expect(
    panel().getByRole("button", { name: "Balanced", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel().getByRole("slider", { name: "Throw speed" }),
  ).toHaveValue("100");
  assert.equal(await page.getByRole("dialog").count(), 0);
  report.checks.push(
    "Non-modal panel opens beside the canvas with existing default feel",
  );
  const balanced = await motion();
  await panel().getByRole("button", { name: "Precise", exact: true }).click();
  const precise = await motion();
  await panel()
    .getByRole("button", { name: "Long Glide", exact: true })
    .click();
  const long = await motion();
  assert.ok(
    precise.travel > 10 &&
      balanced.travel > precise.travel * 1.3 &&
      long.travel > balanced.travel * 1.6,
  );
  report.motion = { balanced, precise, long };
  report.checks.push(
    "Presets immediately change actual travel and stopping duration while the panel remains open",
  );
  await panel().getByRole("switch").click();
  const disabled = await motion();
  assert.equal(disabled.travel, 0);
  assert.equal(disabled.released, 680);
  report.checks.push(
    "Momentum Off prevents coasting but preserves hand dragging",
  );
  await panel().getByRole("switch").click();
  await slider("Throw speed", 175);
  await slider("Deceleration", 80);
  await slider("Maximum speed", 50);
  await expect(panel().getByText("Custom", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await snapshot()).settings.momentum_max_speed)
    .toBe(50);
  report.checks.push(
    "Keyboard sliders update independently, show Custom, and save automatically",
  );
  const saved = (await snapshot()).settings;
  assert.equal(saved.momentum_speed, 175);
  assert.equal(saved.momentum_deceleration, 80);
  await page.screenshot({ path: "evidence/momentum-panel-native.png" });
  for (const [width, height] of [
    [1180, 720],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    const box = await panel().boundingBox();
    assert.ok(
      box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= width &&
        box.y + box.height <= height,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await expect(
      panel().getByRole("button", { name: "Reset defaults" }),
    ).toBeVisible();
  }
  report.checks.push(
    "Panel fits 1180×720, 1440×900 and 1920×1080 without page overflow",
  );
  await shutdown();
  await launch();
  await toggleMomentum();
  for (const [name, value] of [
    ["Throw speed", 175],
    ["Deceleration", 80],
    ["Maximum speed", 50],
  ])
    await expect(
      panel().getByRole("slider", { name, exact: true }),
    ).toHaveValue(String(value));
  report.checks.push("All custom preferences survive full process restart");
  await panel().getByRole("button", { name: "Reset defaults" }).click();
  await expect(
    panel().getByRole("button", { name: "Balanced", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => (await snapshot()).settings.momentum_deceleration)
    .toBe(50);
  await page.keyboard.press("Escape");
  await expect(panel()).toHaveCount(0);
  await expect(page.locator(".v2-tool-menu summary")).toBeFocused();
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await expect
    .poll(async () => Number((await snapshot()).settings.portrait_size))
    .toBe(72);
  await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("save_settings", {
      sections: [],
      values: { portrait_size: 240 },
    }),
  );
  await page.reload();
  await expect(page.locator(".catalogue")).toHaveAttribute(
    "data-zoom-scale",
    String(240 / 72),
  );
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".app.zen-mode")).toBeVisible();
  await page
    .locator(".zen-actions")
    .getByRole("button", { name: "Momentum Pan", exact: true })
    .click();
  await expect(panel()).toBeVisible();
  const zen = await motion();
  assert.ok(zen.travel > 50);
  await page.keyboard.press("Escape");
  await expect(panel()).toHaveCount(0);
  await expect(page.locator(".app.zen-mode")).toBeVisible();
  await page.getByRole("button", { name: "Exit Zen Mode" }).click();
  await expect(page.locator(".app")).not.toHaveClass(/zen-mode/);
  report.checks.push(
    "Reset defaults, focus restoration, Focus and Zen work; Escape closes panel before exiting Zen",
  );
  await toggleMomentum();
  await page.getByRole("button", { name: "Collections", exact: true }).click();
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await expect(panel()).toHaveCount(0);
  const after = await snapshot();
  assert.deepEqual(after.portraits, before.portraits);
  assert.deepEqual(after.sections, before.sections);
  assert.deepEqual(report.errors, []);
  report.checks.push(
    "Navigation closes panel; portraits, categories and folder-link metadata remain unchanged",
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error);
  process.exitCode = 1;
} finally {
  await shutdown();
  await writeFile(
    "evidence/momentum-panel-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        ...report,
        motion: report.motion
          ? Object.fromEntries(
              Object.entries(report.motion).map(([key, value]) => [
                key,
                { ...value, samples: undefined },
              ]),
            )
          : undefined,
      },
      null,
      2,
    ),
  );
}
