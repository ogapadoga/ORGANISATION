import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(`test-data/canvas-scrollbars-${Date.now()}`);
const port = 9424;
const report = { status: "PENDING", root, checks: [], errors: [], drags: [] };
let child, browser, page;
const gallery = () => page.getByRole("main", { name: "Portrait canvas" });
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
const home = async () => {
  await gallery().evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX);
    el.scrollTop = Number(el.dataset.panOriginY);
  });
  await settle();
  const g = await geometry();
  assert.ok(Math.abs(g.planeX - g.x - g.insetX) < 1, JSON.stringify(g));
  assert.ok(Math.abs(g.planeY - g.y - g.insetY) < 1, JSON.stringify(g));
};
const size = async (value) => {
  const currentSize = Math.round((await geometry()).scale * 72);
  await expect
    .poll(async () =>
      Number((await invoke("load_catalogue")).settings.portrait_size),
    )
    .toBe(currentSize);
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: value },
  });
  await page.reload();
  await expect(gallery()).toHaveAttribute(
    "data-zoom-scale",
    String(value / 72),
  );
};
const fittedReset = async () => {
  const zen = await page.locator(".app.zen-mode").count();
  await page
    .locator(zen ? ".zen-actions" : ".masthead")
    .getByRole("button", { name: "Reset view", exact: true })
    .click();
  await expect(async () => {
    const g = await geometry(),
      left = g.planeX - g.x,
      top = g.planeY - g.y;
    const right = g.clientWidth - left - g.planeWidth,
      bottom = g.clientHeight - top - g.planeHeight;
    assert.ok(Math.min(left, top, right, bottom) >= 31.5, JSON.stringify(g));
    assert.ok(
      Math.abs(left - right) < 1 && Math.abs(top - bottom) < 1,
      JSON.stringify(g),
    );
  }).toPass({ timeout: 5000 });
  await expect(gallery()).not.toHaveClass(/is-pan-coasting/);
};
const geometry = () =>
  gallery().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const p = el.querySelector(".catalogue-plane").getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      x: r.left,
      y: r.top,
      width: r.width,
      height: r.height,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      left: el.scrollLeft,
      top: el.scrollTop,
      originX: Number(el.dataset.panOriginX),
      originY: Number(el.dataset.panOriginY),
      scale: Number(el.dataset.zoomScale),
      insetX: Number(el.dataset.frameInsetX),
      insetY: Number(el.dataset.frameInsetY),
      planeX: p.left,
      planeY: p.top,
      planeWidth: p.width,
      planeHeight: p.height,
      columns: [
        ...el.querySelectorAll(".section:not([hidden]) .virtual-grid"),
      ].map((g) => g.dataset.columns),
      inner: [
        ...el.querySelectorAll(".section:not([hidden]) .section-scroll"),
      ].map((s) => s.scrollTop),
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      scrollbarWidth: style.scrollbarWidth,
      bar: getComputedStyle(el, "::-webkit-scrollbar").width,
      planeLayoutWidth: el.querySelector(".catalogue-plane").offsetWidth,
    };
  });
async function dragBar(axis, delta = 25, space = false) {
  const before = await geometry();
  const vertical = axis === "vertical";
  const track = vertical ? before.clientHeight : before.clientWidth;
  const total = vertical ? before.scrollHeight : before.scrollWidth;
  const offset = vertical ? before.top : before.left;
  const thumb = Math.max(28, (track * track) / total);
  const center = (offset / (total - track)) * (track - thumb) + thumb / 2;
  const x = vertical ? before.x + before.clientWidth + 7 : before.x + center;
  const y = vertical ? before.y + center : before.y + before.clientHeight + 7;
  await page.mouse.move(x, y);
  if (space) await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(
    x + (vertical ? 0 : delta),
    y + (vertical ? delta : 0),
    { steps: 8 },
  );
  await page.mouse.up();
  if (space) await page.keyboard.up("Space");
  await settle();
  const after = await geometry();
  const moved = vertical ? after.top - before.top : after.left - before.left;
  assert.ok(
    moved > 20,
    `Native ${axis} thumb did not drag: ${JSON.stringify({ before, after, x, y })}`,
  );
  assert.equal(after.scale, before.scale);
  assert.deepEqual(after.columns, before.columns);
  assert.deepEqual(after.inner, before.inner);
  assert.ok(
    Math.abs(
      (vertical ? before.planeY - after.planeY : before.planeX - after.planeX) -
        moved,
    ) < 1,
  );
  await expect(gallery()).not.toHaveClass(
    /is-space-dragging|is-scrub-dragging/,
  );
  report.drags.push({ axis, space, before, after });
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
  for (let i = 0; i < 120; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    if (ready) break;
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready, "Isolated native app failed to start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await gallery().waitFor();
  const original = await invoke("load_catalogue");
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 72 },
  });
  await page.reload();
  await gallery().waitFor();
  await settle();
  await check(
    "Right and bottom canvas scrollbars stay visible, reserve 14px and leave the fitted columns aligned",
    async () => {
      const g = await geometry();
      report.initial = g;
      assert.equal(g.overflowX, "scroll");
      assert.equal(g.overflowY, "scroll");
      assert.equal(g.scrollbarWidth, "auto");
      assert.equal(g.bar, "14px");
      assert.equal(g.width - g.clientWidth, 14);
      assert.equal(g.height - g.clientHeight, 14);
      assert.equal(g.planeLayoutWidth, g.clientWidth);
      assert.equal(g.left, g.originX);
      assert.equal(g.top, g.originY);
      for (const scroller of await page.locator(".section-scroll").all())
        assert.equal(
          await scroller.evaluate((el) => getComputedStyle(el).scrollbarWidth),
          "none",
        );
    },
  );
  await check(
    "Original home has three grid squares of margin and current Reset fits the full roster after panning",
    async () => {
      const frame = await gallery().evaluate((el) => {
        const viewport = el.getBoundingClientRect();
        const roster = el
          .querySelector(".section:not([hidden])")
          .getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          left: roster.left - viewport.left,
          top: roster.top - viewport.top,
          grid: style.backgroundSize,
          phase: style.backgroundPosition,
          margin: Number(el.dataset.rosterMargin),
        };
      });
      assert.ok(
        Math.abs(frame.left - 144) < 1 && Math.abs(frame.top - 144) < 1,
        JSON.stringify(frame),
      );
      assert.ok(
        frame.grid.split(",").every((layer) => layer.trim() === "48px 48px"),
      );
      assert.ok(
        frame.phase.split(",").every((layer) => layer.trim() === "0px 0px"),
      );
      assert.equal(frame.margin, 144);
      report.frame = frame;
      await gallery().evaluate((el) => {
        el.scrollLeft += 125;
        el.scrollTop += 210;
      });
      await settle();
      await fittedReset();
      await size(72);
      await home();
      await page.screenshot({ path: "evidence/roster-grid-margin-native.png" });
    },
  );
  await check(
    "Wheel input over every column scrolls the shared canvas and keeps all inner offsets at zero at original zoom",
    async () => {
      for (let column = 0; column < 3; column++) {
        await home();
        const g = await geometry();
        const x = g.x + (g.clientWidth * (column + 0.5)) / 3;
        await page.mouse.move(x, g.y + 150);
        const headings = () =>
          page
            .locator(".section:not([hidden]) .section-heading")
            .evaluateAll((els) =>
              els.map((el) => el.getBoundingClientRect().top),
            );
        const before = await headings();
        await page.mouse.wheel(0, 300);
        await expect
          .poll(async () => (await geometry()).top)
          .toBeGreaterThan(g.top + 100);
        const after = await geometry(),
          moved = after.top - g.top;
        const afterHeadings = await headings();
        for (let i = 0; i < 3; i++)
          assert.ok(Math.abs(before[i] - afterHeadings[i] - moved) < 1);
        assert.deepEqual(after.inner, [0, 0, 0]);
        assert.deepEqual(after.columns, g.columns);
      }
      await home();
    },
  );
  await check(
    "Original-zoom canvas scrolling reaches the final rows without rendering all 1,000 cards or scrolling any inner viewport",
    async () => {
      const ids = () =>
        gallery()
          .locator("[data-portrait-id]")
          .evaluateAll((els) => els.map((el) => el.dataset.portraitId));
      const initialIds = await ids();
      const expectedLast = await gallery().evaluate((el) => {
        const plane = el.querySelector(".catalogue-plane");
        el.scrollTop =
          Number(el.dataset.panOriginY) + plane.offsetHeight - el.clientHeight;
        return plane.offsetHeight;
      });
      await expect.poll(ids).not.toEqual(initialIds);
      const count = await gallery().locator("[data-portrait-id]").count();
      assert.ok(
        count > 0 && count < 400,
        `Virtualization rendered ${count} cards`,
      );
      const g = await geometry();
      assert.ok(g.top - g.originY > expectedLast - g.clientHeight - 2);
      assert.deepEqual(g.inner, [0, 0, 0]);
      await gallery().focus();
      await page.keyboard.press("PageUp");
      await expect.poll(async () => (await geometry()).top).toBeLessThan(g.top);
      assert.deepEqual((await geometry()).inner, [0, 0, 0]);
      await home();
    },
  );
  await check(
    "Actual thumb drags move the whole compact canvas on both axes without moving photos inside their frames",
    async () => {
      await dragBar("horizontal");
      await dragBar("vertical");
      await home();
    },
  );
  await check(
    "Native scrollbars keep working with the Zoom tool and held Space, without zooming or starting a hand drag",
    async () => {
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      await dragBar("horizontal");
      await dragBar("vertical", 25, true);
      await page.keyboard.press("Escape");
      await home();
    },
  );
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 240 },
  });
  await page.reload();
  await gallery().waitFor();
  await settle();
  await check(
    "Zoomed vertical thumb reaches lower virtualized portraits and horizontal thumb pans full columns",
    async () => {
      const ids = () =>
        page
          .locator("[data-portrait-id]")
          .evaluateAll((els) => els.map((e) => e.dataset.portraitId));
      const initialIds = await ids();
      assert.ok(initialIds.length > 0);
      await dragBar("vertical", 100);
      await dragBar("horizontal");
      await expect.poll(ids).not.toEqual(initialIds);
      assert.ok((await page.locator("[data-portrait-id]").count()) > 0);
      await home();
      const g = await geometry();
      assert.equal(g.left, g.originX);
      assert.equal(g.top, g.originY);
    },
  );
  await check(
    "Ctrl-wheel stays anchored after scrollbar navigation; Space momentum and Reset view remain usable",
    async () => {
      await dragBar("horizontal");
      await dragBar("vertical", 15);
      const g = await geometry(),
        x = g.x + 180,
        y = g.y + 180;
      const world = async () => {
        const v = await geometry();
        return {
          x: (x - v.planeX) / v.scale,
          y: (y - v.planeY) / v.scale,
          scale: v.scale,
        };
      };
      const before = await world();
      await page.mouse.move(x, y);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -120);
      await page.keyboard.up("Control");
      await expect
        .poll(async () => (await geometry()).scale)
        .toBeGreaterThan(before.scale);
      await settle();
      const after = await world();
      assert.ok(
        Math.abs(before.x - after.x) < 1 && Math.abs(before.y - after.y) < 1,
      );
      await home();
      const start = await geometry();
      await page.mouse.move(x, y);
      await page.keyboard.down("Space");
      await page.mouse.down();
      await page.waitForTimeout(35);
      await page.mouse.move(x - 90, y - 70, { steps: 5 });
      await page.mouse.up();
      await page.keyboard.up("Space");
      await expect
        .poll(async () => (await geometry()).left)
        .toBeGreaterThan(start.left + 90);
      const previousSize = Math.round((await geometry()).scale * 72);
      await fittedReset();
      await size(previousSize);
      await home();
      const end = await geometry();
      assert.equal(end.left, end.originX);
      assert.equal(end.top, end.originY);
      await expect(gallery()).not.toHaveClass(/is-pan-coasting/);
    },
  );
  await check(
    "Focus, Zen, minimum window and resize retain both draggable bars and correct viewport geometry",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await expect
        .poll(async () =>
          Number((await invoke("load_catalogue")).settings.portrait_size),
        )
        .toBe(72);
      await size(240);
      await page.getByRole("button", { name: "Enter Zen Mode" }).click();
      await expect(page.locator(".app")).toHaveClass(/zen-mode/);
      await home();
      await dragBar("horizontal");
      await dragBar("vertical", 15);
      await page.getByRole("button", { name: "Exit Zen Mode" }).click();
      await expect(page.locator(".app")).not.toHaveClass(/zen-mode/);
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
        await home();
        const g = await geometry();
        await expect(async () => {
          const current = await geometry();
          assert.ok(
            Math.abs(current.planeLayoutWidth - (current.clientWidth - 64)) < 1,
          );
        }).toPass({ timeout: 5000 });
        assert.equal(g.width - g.clientWidth, 14);
        assert.equal(g.height - g.clientHeight, 14);
        await dragBar("horizontal");
        await dragBar("vertical", 15);
      }
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await settle();
      await home();
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await page.mouse.click(
        (await geometry()).x + 100,
        (await geometry()).y + 100,
        { button: "right" },
      );
      await page
        .getByRole("menuitem", { name: "Fit on Screen", exact: true })
        .click();
      await expect.poll(async () => (await geometry()).scale).toBe(1);
      await settle();
      const g = await geometry();
      assert.equal(g.left, g.originX);
      assert.equal(g.top, g.originY);
      await expect
        .poll(() =>
          gallery()
            .locator(".section:not([hidden])")
            .evaluateAll(
              (els) =>
                els.length === 3 &&
                els.every(
                  (el) => el.querySelectorAll("[data-portrait-id]").length > 0,
                ),
            ),
        )
        .toBe(true);
      const visibleCounts = await gallery()
        .locator(".section:not([hidden])")
        .evaluateAll((els) =>
          els.map((el) => el.querySelectorAll("[data-portrait-id]").length),
        );
      assert.ok(
        visibleCounts.every((count) => count > 0),
        `Returning from focus left empty columns: ${visibleCounts}`,
      );
      await page.mouse.move(50, 50);
      await page.screenshot({ path: "evidence/canvas-scrollbars-native.png" });
    },
  );
  await check(
    "Room navigation restores the canvas and all 1,000 portrait records and category metadata remain unchanged",
    async () => {
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await settle();
      const g = await geometry();
      assert.equal(g.left, g.originX);
      assert.equal(g.top, g.originY);
      const final = await invoke("load_catalogue");
      assert.deepEqual(final.portraits, original.portraits);
      assert.deepEqual(final.sections, original.sections);
      assert.equal(original.portraits.length, 1000);
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  await page?.screenshot({ path: "evidence/canvas-scrollbars-failure.png" });
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/canvas-scrollbars-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
