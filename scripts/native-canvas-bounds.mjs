import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(`test-data/canvas-bounds-${Date.now()}`),
  port = 9442;
const report = { status: "PENDING", root, checks: [], errors: [], bounds: [] };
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
const geometry = () =>
  gallery().evaluate((el) => {
    const r = el.getBoundingClientRect(),
      p = el.querySelector(".catalogue-plane").getBoundingClientRect();
    return {
      width: el.clientWidth,
      height: el.clientHeight,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      left: el.scrollLeft,
      top: el.scrollTop,
      originX: Number(el.dataset.panOriginX),
      originY: Number(el.dataset.panOriginY),
      scale: Number(el.dataset.zoomScale),
      framed: el.dataset.framed === "true",
      insetX: Number(el.dataset.frameInsetX),
      insetY: Number(el.dataset.frameInsetY),
      planeLeft: p.left - r.left,
      planeTop: p.top - r.top,
      planeRight: p.right - r.left,
      planeBottom: p.bottom - r.top,
      planeWidth: p.width,
      planeHeight: p.height,
      inner: [...el.querySelectorAll(".section-scroll")].map(
        (s) => s.scrollTop,
      ),
      coasting: el.classList.contains("is-pan-coasting"),
    };
  });
async function scroll(x, y) {
  await gallery().evaluate(
    (el, [x, y]) => {
      el.scrollLeft = x;
      el.scrollTop = y;
    },
    [x, y],
  );
  await settle();
  await expect(async () => assertBounds(await geometry())).toPass({
    timeout: 5000,
  });
  return geometry();
}
async function reset() {
  const zen = await page.locator(".app.zen-mode").count();
  await page
    .locator(zen ? ".zen-actions" : ".masthead")
    .getByRole("button", { name: "Reset view", exact: true })
    .click();
  await expect(async () => {
    const g = await geometry();
    assert.equal(g.framed, true);
    assert.ok(
      Math.min(
        g.planeLeft,
        g.planeTop,
        g.width - g.planeRight,
        g.height - g.planeBottom,
      ) >= 31.5,
      JSON.stringify(g),
    );
    assert.ok(
      Math.abs(g.planeLeft - (g.width - g.planeRight)) < 1 &&
        Math.abs(g.planeTop - (g.height - g.planeBottom)) < 1,
      JSON.stringify(g),
    );
  }).toPass({ timeout: 5000 });
}
function assertBounds(g) {
  assert.ok(
    g.originX >= 0 && g.originX <= 48 && g.originY >= 0 && g.originY <= 48,
  );
  const edgeX = g.insetX + g.originX,
    edgeY = g.insetY + g.originY;
  assert.ok(
    g.scrollWidth <=
      Math.ceil(Math.max(g.width + g.originX, g.planeWidth + 2 * edgeX)) + 1,
    JSON.stringify(g),
  );
  assert.ok(
    g.scrollHeight <=
      Math.ceil(Math.max(g.height, g.planeHeight + 2 * edgeY)) + 1,
    JSON.stringify(g),
  );
  assert.ok(
    g.planeLeft <= edgeX + 1 && g.planeTop <= edgeY + 1,
    JSON.stringify(g),
  );
  assert.ok(
    g.planeRight >= Math.min(g.width, g.planeWidth + edgeX) - edgeX - 1 &&
      g.planeBottom >= Math.min(g.height, g.planeHeight + edgeY) - edgeY - 1,
    JSON.stringify(g),
  );
  assert.ok(
    g.left >= 0 &&
      g.left <= g.scrollWidth - g.width + 1 &&
      g.top >= 0 &&
      g.top <= g.scrollHeight - g.height + 1,
  );
  assert.ok(g.inner.every((v) => v === 0));
}
async function settings(values) {
  const visibleSize = Math.round((await geometry()).scale * 72);
  await expect
    .poll(async () =>
      Number((await invoke("load_catalogue")).settings.portrait_size),
    )
    .toBe(visibleSize);
  await invoke("save_settings", { sections: [], values });
  await page.reload();
  await gallery().waitFor();
  await settle();
}
async function flick(dx, dy) {
  const r = await gallery().boundingBox(),
    x = r.x + r.width / 2,
    y = r.y + r.height / 2;
  await page.mouse.move(x, y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect.poll(async () => (await geometry()).coasting).toBe(false);
  const g = await geometry();
  assertBounds(g);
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
  assert.ok(ready, "Native app did not start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await gallery().waitFor();
  const original = await invoke("load_catalogue");
  await settings({ portrait_size: 72 });
  await check(
    "Original home retains its three-square inset and Reset fits with even margins and at most one extra square of travel",
    async () => {
      const initial = await geometry();
      assert.ok(
        Math.abs(initial.planeLeft - 144) < 1 &&
          Math.abs(initial.planeTop - 144) < 1,
      );
      await reset();
      const g = await geometry();
      assertBounds(g);
      assert.equal(g.originX, 48);
      assert.equal(g.originY, 48);
    },
  );
  await check(
    "Native scroll bounds limit every edge at normal, enlarged and maximum zoom",
    async () => {
      for (const size of [72, 240, 1600]) {
        await settings({ portrait_size: size });
        for (const [x, y] of [
          [-1e9, -1e9],
          [1e9, -1e9],
          [-1e9, 1e9],
          [1e9, 1e9],
        ]) {
          const g = await scroll(x, y);
          assertBounds(g);
          report.bounds.push(g);
        }
        const edge = await geometry();
        assert.ok(
          Math.abs(edge.planeRight - (edge.width - 192)) < 2 &&
            // The existing canvas height uses integer offsetHeight; at maximum
            // zoom one layout pixel can span more than 22 screen pixels.
            Math.abs(edge.planeBottom - (edge.height - 192)) <
              Math.max(2, edge.scale),
          JSON.stringify(edge),
        );
      }
    },
  );
  await check(
    "Final virtualized rows remain reachable and all inner columns stay at zero",
    async () => {
      await settings({ portrait_size: 72 });
      await scroll(1e9, 1e9);
      const last = original.sections
        .map(
          (s) =>
            original.portraits
              .filter((p) => p.sectionId === s.id)
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .at(-1)?.id,
        )
        .filter(Boolean);
      await expect
        .poll(() =>
          gallery()
            .locator("[data-portrait-id]")
            .evaluateAll((els) => els.map((el) => el.dataset.portraitId)),
        )
        .toEqual(expect.arrayContaining(last));
      const count = await gallery().locator("[data-portrait-id]").count();
      assert.ok(count > 0 && count < 400);
      report.mountedAtBottom = count;
    },
  );
  await check(
    "Real Space throws stop at the boundary and reverse cleanly without drifting into empty canvas",
    async () => {
      await settings({ portrait_size: 240 });
      const end = await scroll(1e9, 1e9);
      await scroll(end.left - 60, end.top - 60);
      const stopped = await flick(-140, -140);
      assert.equal(stopped.left, end.left);
      assert.equal(stopped.top, end.top);
      const reversed = await flick(100, 100);
      assert.ok(
        reversed.left < stopped.left - 50 && reversed.top < stopped.top - 50,
      );
      await scroll(10, 10);
      const start = await flick(120, 120);
      assert.equal(start.left, 0);
      assert.equal(start.top, 0);
    },
  );
  await check(
    "Zooming out from the far edge clamps the old position to the new content bounds",
    async () => {
      await scroll(1e9, 1e9);
      await page.keyboard.press("Escape");
      const box = await gallery().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, 4000);
      await page.keyboard.up("Control");
      await expect.poll(async () => (await geometry()).scale).toBeLessThan(1);
      assert.ok((await geometry()).scale >= 1 / 72);
      await settle();
      assertBounds(await geometry());
      await reset();
    },
  );
  await check(
    "Narrow manual rows, filtered/empty results and focus/Zen stay inside the same screen-space limits",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await page.getByRole("button", { name: "Enter Zen Mode" }).click();
      await expect(page.locator(".app")).toHaveClass(/zen-mode/);
      assertBounds(await scroll(1e9, 1e9));
      await reset();
      await page.getByRole("button", { name: "Exit Zen Mode" }).click();
      await expect(page.locator(".app")).not.toHaveClass(/zen-mode/);
      await page
        .getByRole("button", { name: "Show all sections", exact: true })
        .click();
      const input = page.getByRole("spinbutton", {
        name: "Photos per row for Blush",
        exact: true,
      });
      await input.fill("1");
      await input.press("Tab");
      await settle();
      assertBounds(await scroll(1e9, 1e9));
      const search = page.getByRole("textbox", {
        name: "Search portraits",
        exact: true,
      });
      await search.fill("NO MATCHING PORTRAIT 897345");
      await expect(gallery().locator("[data-portrait-id]")).toHaveCount(0);
      assertBounds(await scroll(1e9, 1e9));
      await search.fill("");
      await reset();
    },
  );
  await check(
    "Minimum/large windows preserve bounded scrolling and Reset restores the original frame",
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
        assertBounds(await scroll(1e9, 1e9));
        if (width === 1180) {
          // The size=1 floor cannot fully fit every arbitrarily tall roster.
          const floor = await geometry();
          assert.equal(floor.scale, 1 / 72);
          assert.ok(floor.planeHeight > floor.height - 64);
          report.minimumZoomFitLimit = {
            scale: floor.scale,
            viewportHeight: floor.height,
            rosterHeight: floor.planeHeight,
            fullFitCertified: false,
          };
          const lastBlush = original.portraits
            .filter((p) => p.sectionId === "blush")
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .at(-1).id;
          await expect(
            gallery().locator(`[data-portrait-id="${lastBlush}"]`),
          ).toBeAttached();
          report.checks.push(
            "At the existing minimum zoom, a one-photo-per-row roster can exceed a small viewport; bounded scrolling still reaches its final row (full fit is explicitly not certified)",
          );
          const rowCount = page.getByRole("spinbutton", {
            name: "Photos per row for Blush",
            exact: true,
          });
          await rowCount.fill("5");
          await rowCount.press("Tab");
          await expect(
            page
              .getByRole("region", { name: "Blush", exact: true })
              .locator(".virtual-grid"),
          ).toHaveAttribute("data-columns", "5");
        }
        await reset();
      }
      await page.screenshot({ path: "evidence/canvas-bounds-native.png" });
      await cdp.send("Emulation.clearDeviceMetricsOverride");
    },
  );
  await check(
    "Navigation and persistence preserve all fixture portrait/category records with no page errors",
    async () => {
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await gallery().waitFor();
      await settle();
      await reset();
      assertBounds(await geometry());
      const after = await invoke("load_catalogue");
      assert.deepEqual(after.portraits, original.portraits);
      assert.deepEqual(after.sections, original.sections);
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  process.exitCode = 1;
  if (page && !page.isClosed())
    await page.screenshot({ path: "evidence/canvas-bounds-failure.png" });
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    "evidence/canvas-bounds-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
