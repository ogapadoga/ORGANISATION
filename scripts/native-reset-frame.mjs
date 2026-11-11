import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve(`test-data/reset-frame-${Date.now()}`),
  port = 9446;
const report = { status: "PENDING", root, checks: [], errors: [], frames: [] };
let child, browser, page;
const gallery = () => page.getByRole("main", { name: "Portrait canvas" });
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const settle = () =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
const geometry = () =>
  gallery().evaluate((el) => {
    const v = el.getBoundingClientRect(),
      p = el.querySelector(".catalogue-plane").getBoundingClientRect();
    return {
      width: el.clientWidth,
      height: el.clientHeight,
      left: p.left - v.left,
      top: p.top - v.top,
      right: el.clientWidth - (p.right - v.left),
      bottom: el.clientHeight - (p.bottom - v.top),
      scale: Number(el.dataset.zoomScale),
      framed: el.dataset.framed,
      columns: [
        ...el.querySelectorAll(".section:not([hidden]) .virtual-grid"),
      ].map((g) => g.dataset.columns),
      photos: [...el.querySelectorAll("[data-portrait-id]")].map(
        (p) => p.dataset.portraitId,
      ),
      inner: [...el.querySelectorAll(".section-scroll")].map(
        (s) => s.scrollTop,
      ),
    };
  });
function assertFrame(g) {
  assert.equal(g.framed, "true");
  for (const edge of ["left", "right", "top", "bottom"])
    assert.ok(g[edge] >= 31.5, JSON.stringify(g));
  assert.ok(
    Math.abs(g.left - g.right) < 1 && Math.abs(g.top - g.bottom) < 1,
    JSON.stringify(g),
  );
  assert.ok(g.inner.every((v) => v === 0));
}
async function reset() {
  const inZen = await page.locator(".app.zen-mode").count();
  const controls = page.locator(inZen ? ".zen-actions" : ".masthead");
  await controls
    .getByRole("button", { name: "Reset view", exact: true })
    .click();
  await expect.poll(async () => (await geometry()).framed).toBe("true");
  await expect
    .poll(async () => {
      const g = await geometry();
      return (
        Math.abs(g.left - g.right) < 1 &&
        Math.abs(g.top - g.bottom) < 1 &&
        g.left >= 31.5 &&
        g.top >= 31.5
      );
    })
    .toBe(true);
  await settle();
  const g = await geometry();
  assertFrame(g);
  report.frames.push(g);
  return g;
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 160; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (ready) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await gallery().waitFor();
  const seeded = await snapshot(),
    remove = seeded.sections.flatMap((s) =>
      seeded.portraits
        .filter((p) => p.sectionId === s.id)
        .slice(30)
        .map((p) => p.id),
    );
  await invoke("catalogue_tools", { action: { kind: "trash", ids: remove } });
  await page.reload();
  await gallery().waitFor();
  await settle();
  const original = await snapshot();
  assert.equal(original.portraits.length, 90);
  await check(
    "Reset frames all 90 portraits with even outer margins, retains row counts and is repeatable",
    async () => {
      const columns = (await geometry()).columns;
      const first = await reset();
      assert.deepEqual(first.columns, columns);
      assert.equal(new Set(first.photos).size, 90);
      const second = await reset();
      assert.equal(second.scale, first.scale);
      assert.ok(Math.abs(second.left - first.left) < 1);
    },
  );
  await check(
    "Reset cancels zoom/hand motion and refits after panning and enlarged zoom",
    async () => {
      await invoke("save_settings", {
        sections: [],
        values: { portrait_size: 240 },
      });
      await page.reload();
      await gallery().waitFor();
      await gallery().evaluate((el) => {
        el.scrollLeft += 500;
        el.scrollTop += 500;
      });
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      const g = await reset();
      assert.ok(g.scale < 1);
      await expect(gallery()).not.toHaveClass(
        /is-pan-coasting|is-scrub-dragging|is-zoom-tool/,
      );
    },
  );
  await check(
    "Uneven manual row counts fit the complete column group without reordering or reflowing",
    async () => {
      for (const [name, count] of [
        ["Blush", 3],
        ["Powder", 5],
        ["Cream", 7],
      ]) {
        const input = page.getByRole("spinbutton", {
          name: `Photos per row for ${name}`,
          exact: true,
        });
        await input.fill(String(count));
        await input.press("Tab");
      }
      await settle();
      const g = await reset();
      assert.deepEqual(g.columns, ["3", "5", "7"]);
      assert.equal(new Set(g.photos).size, 90);
    },
  );
  await check(
    "Focus and Zen each fit their visible columns with the same minimum frame",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await settle();
      const focus = await reset();
      assert.equal(new Set(focus.photos).size, 30);
      await page.getByRole("button", { name: "Enter Zen Mode" }).click();
      await expect(page.locator(".app")).toHaveClass(/zen-mode/);
      await expect(page.locator(".zen-actions")).toBeVisible();
      assertFrame(await reset());
      await page.getByRole("button", { name: "Exit Zen Mode" }).click();
      await expect(page.locator(".app")).not.toHaveClass(/zen-mode/);
      await page
        .getByRole("button", { name: "Show all sections", exact: true })
        .click();
      await settle();
      await reset();
    },
  );
  await check(
    "Wheel and scrub zoom start smoothly from a fitted overview below the old 100% minimum",
    async () => {
      const before = await reset(),
        r = await gallery().boundingBox();
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -100);
      await page.keyboard.up("Control");
      await expect
        .poll(async () => (await geometry()).scale)
        .toBeGreaterThan(before.scale);
      const wheel = await geometry();
      assert.ok(wheel.scale < 1);
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      await page.mouse.down();
      await page.mouse.move(r.x + r.width / 2 + 60, r.y + r.height / 2, {
        steps: 8,
      });
      await page.mouse.up();
      await expect
        .poll(async () => (await geometry()).scale)
        .toBeGreaterThan(wheel.scale);
      await reset();
    },
  );
  await check(
    "Reset refits at minimum/large windows; narrow rows and empty search results remain centred",
    async () => {
      const cdp = await browser.contexts()[0].newCDPSession(page);
      for (const [width, height] of [
        [1180, 720],
        [1920, 1080],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await settle();
        await reset();
      }
      await page.screenshot({ path: "evidence/reset-frame-native.png" });
      for (const name of ["Blush", "Powder", "Cream"]) {
        const input = page.getByRole("spinbutton", {
          name: `Photos per row for ${name}`,
          exact: true,
        });
        await input.fill("1");
        await input.press("Tab");
      }
      await settle();
      await reset();
      const search = page.getByRole("textbox", {
        name: "Search portraits",
        exact: true,
      });
      await search.fill("NO MATCHES 9324502");
      await expect(gallery().locator("[data-portrait-id]")).toHaveCount(0);
      await reset();
      await search.fill("");
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await settle();
      await reset();
    },
  );
  await check(
    "Original-zoom Fit on Screen remains distinct from automatic Reset framing",
    async () => {
      await page
        .getByRole("button", { name: "ALL", exact: true })
        .click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Fit on Screen", exact: true })
        .click();
      await expect.poll(async () => (await geometry()).scale).toBe(1);
      await expect.poll(async () => (await geometry()).framed).toBe("false");
      const legacy = await geometry();
      assert.ok(
        Math.abs(legacy.left - 144) < 1 && Math.abs(legacy.top - 144) < 1,
      );
      await reset();
    },
  );
  await check(
    "Saved views retain the centred frame and low overview zoom",
    async () => {
      const expected = await reset();
      await page
        .getByRole("button", { name: "Saved views", exact: true })
        .click();
      await page.getByLabel("Name", { exact: true }).fill("Centred overview");
      await page
        .getByRole("button", { name: "Save current view", exact: true })
        .click();
      await expect
        .poll(async () =>
          (await snapshot()).workspace.views.some(
            (v) => v.name === "Centred overview",
          ),
        )
        .toBe(true);
      const saved = (await snapshot()).workspace.views.find(
        (v) => v.name === "Centred overview",
      );
      assert.equal(saved.value.framed, true);
      assert.equal(saved.value.size, Math.round(expected.scale * 72));
      await page
        .getByRole("button", { name: "← Portraits", exact: true })
        .click();
      await invoke("save_settings", {
        sections: [],
        values: { portrait_size: 240 },
      });
      await page.reload();
      await gallery().waitFor();
      await page
        .getByRole("button", { name: "Saved views", exact: true })
        .click();
      await page
        .getByRole("row")
        .filter({ hasText: "Centred overview" })
        .getByRole("button", { name: "Open", exact: true })
        .click();
      await gallery().waitFor();
      await expect
        .poll(async () => (await geometry()).scale)
        .toBe(expected.scale);
      await settle();
      assertFrame(await geometry());
    },
  );
  await check(
    "Low overview zoom persists and all portrait/category records remain unchanged",
    async () => {
      const g = await reset();
      await expect
        .poll(async () => Number((await snapshot()).settings.portrait_size))
        .toBe(Math.round(g.scale * 72));
      const data = await snapshot();
      assert.deepEqual(data.portraits, original.portraits);
      assert.deepEqual(data.sections, original.sections);
      await page.reload();
      await gallery().waitFor();
      await settle();
      assert.equal((await geometry()).scale, g.scale);
      await reset();
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  process.exitCode = 1;
  if (page && !page.isClosed())
    await page.screenshot({ path: "evidence/reset-frame-failure.png" });
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    "evidence/reset-frame-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
