import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(`test-data/photos-per-row-${Date.now()}`),
  port = 9430;
const report = {
  status: "PENDING",
  root,
  checks: [],
  errors: [],
  measurements: [],
};
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const canvas = () => page.locator(".catalogue");
const input = (name) =>
  page.getByRole("spinbutton", {
    name: `Photos per row for ${name}`,
    exact: true,
  });
const columns = () =>
  canvas()
    .locator(".section:not([hidden]) .virtual-grid")
    .evaluateAll((els) => els.map((el) => Number(el.dataset.columns)));
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
const position = () =>
  canvas().evaluate((el) => ({
    x: el.scrollLeft - Number(el.dataset.panOriginX),
    y: el.scrollTop - Number(el.dataset.panOriginY),
    scale: Number(el.dataset.zoomScale),
    inner: [...el.querySelectorAll(".section-scroll")].map((s) => s.scrollTop),
  }));
async function choose(name, value) {
  await input(name).fill("");
  await input(name).fill(String(value));
  await input(name).press("Tab");
  await settle();
}
// Pixel-geometry assertions use original zoom; auto-framed Reset has its own suite.
async function reset() {
  await page
    .getByRole("button", { name: "ALL", exact: true })
    .click({ button: "right" });
  await page
    .getByRole("menuitem", { name: "Fit on Screen", exact: true })
    .click();
  await expect(canvas()).toHaveAttribute("data-zoom-scale", "1");
  await settle();
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function assertFocusFill() {
  let geometry;
  // Native fullscreen/viewport changes settle through ResizeObserver and React.
  // Keep every geometry tolerance, but wait for the actual layout contract.
  await expect(async () => {
    geometry = await canvas().evaluate((el) => {
      const viewport = el.getBoundingClientRect();
      const section = el.querySelector(".section:not([hidden])");
      const bounds = section.getBoundingClientRect();
      const photos = [
        ...section.querySelectorAll('[data-row="0"] .portrait-photo'),
      ].map((p) => p.getBoundingClientRect());
      return {
        canvas: el.clientWidth,
        section: bounds.width,
        left: bounds.left - viewport.left,
        right: viewport.left + el.clientWidth - bounds.right,
        photos: photos.length,
        columns: Number(section.querySelector(".virtual-grid").dataset.columns),
        first: photos[0].left - bounds.left,
        last: bounds.right - photos.at(-1).right,
      };
    });
    assert.ok(
      Math.abs(geometry.left - 32) < 2 && Math.abs(geometry.right - 32) < 2,
      JSON.stringify(geometry),
    );
    assert.ok(
      geometry.section >= geometry.canvas - 66,
      JSON.stringify(geometry),
    );
    assert.equal(geometry.photos, geometry.columns);
    assert.ok(
      Math.abs(geometry.first - geometry.last) < 2,
      JSON.stringify(geometry),
    );
  }).toPass({ timeout: 5000, intervals: [16, 50, 100, 250] });
  report.measurements.push({ focusFill: geometry });
}
async function start(seed = false) {
  const env = { ...process.env };
  delete env.ORGANISATION_SEED;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, `webview-${Date.now()}`),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (ready) break;
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready, "Isolated native app failed to start");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await input("Blush").waitFor();
  await settle();
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const done = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await done;
  }
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("Old debug endpoint did not stop");
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  await start(true);
  await expect
    .poll(() =>
      page.locator(".section:not([hidden])").evaluateAll((sections) => {
        const boxes = sections.map((section) =>
          section.getBoundingClientRect(),
        );
        return (
          boxes.length === 3 &&
          boxes
            .slice(1)
            .every(
              (box, index) => Math.abs(box.left - boxes[index].right) < 0.1,
            )
        );
      }),
    )
    .toBe(true);
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 72 },
  });
  await page.reload();
  await input("Blush").waitFor();
  await settle();
  const original = await snapshot();
  await check(
    "Each heading immediately applies and saves its own 5 / 7 / 6 photos per row without changing thumbnail size or zoom",
    async () => {
      await expect(input("Blush")).toHaveValue("");
      await expect(input("Blush")).toHaveAttribute(
        "placeholder",
        String((await columns())[0]),
      );
      await canvas().evaluate((el) => {
        el.scrollTop = Number(el.dataset.panOriginY) + 500;
      });
      await choose("Blush", 5);
      await choose("Powder", 7);
      await choose("Cream", 6);
      await expect.poll(columns).toEqual([5, 7, 6]);
      await reset();
      assert.deepEqual(await position(), {
        x: 0,
        y: 0,
        scale: 1,
        inner: [0, 0, 0],
      });
      await expect
        .poll(async () => {
          const s = (await snapshot()).settings;
          return [
            s.portrait_columns_blush,
            s.portrait_columns_powder,
            s.portrait_columns_cream,
          ];
        })
        .toEqual([5, 7, 6]);
      const widths = await canvas()
        .locator(".section:not([hidden])")
        .evaluateAll((els) =>
          els.map((el) => ({
            name: el.getAttribute("aria-label"),
            columns: Number(el.querySelector(".virtual-grid").dataset.columns),
            width: el.querySelector(".portrait-photo").getBoundingClientRect()
              .width,
          })),
        );
      report.measurements.push({ overview: widths });
      assert.ok(
        widths.every((item) => Math.abs(item.width - widths[0].width) < 0.1),
      );
    },
  );
  await check(
    "Manual rows shrink their category boundary to even photo insets, with usable controls at 1 / 2 / 4 columns",
    async () => {
      const measurements = [];
      for (const count of [1, 2, 4]) {
        await choose("Blush", count);
        await reset();
        const bounds = await page
          .locator('[data-section-id="blush"]')
          .evaluate((el) => {
            const section = el.getBoundingClientRect();
            const photos = [
              ...el.querySelectorAll('[data-row="0"] .portrait-photo'),
            ].map((photo) => photo.getBoundingClientRect());
            const first = photos[0],
              last = photos.at(-1);
            const field = el.querySelector("input").getBoundingClientRect();
            const auto = el
              .querySelector(".photos-per-row-control button")
              .getBoundingClientRect();
            const next = el.nextElementSibling.getBoundingClientRect();
            return {
              count: photos.length,
              leftInset: first.left - section.left,
              rightInset: section.right - last.right,
              photoWidth: first.width,
              photoHeight: first.height,
              categoryWidth: section.width,
              nextGap: next.left - section.right,
              controlsInside:
                field.left >= section.left &&
                field.right <= section.right &&
                auto.right <= section.right,
            };
          });
        assert.equal(bounds.count, count);
        // Windows display scaling rounds 1px borders to physical pixel sizes.
        assert.ok(Math.abs(bounds.leftInset - 15) < 1, JSON.stringify(bounds));
        assert.ok(
          Math.abs(bounds.rightInset - bounds.leftInset) < 2,
          JSON.stringify(bounds),
        );
        assert.ok(bounds.controlsInside, JSON.stringify(bounds));
        assert.ok(Math.abs(bounds.nextGap) < 0.1);
        measurements.push(bounds);
      }
      assert.ok(
        measurements.every(
          (m) => Math.abs(m.photoWidth - measurements[0].photoWidth) < 0.1,
        ),
      );
      assert.ok(
        measurements[0].categoryWidth < measurements[1].categoryWidth &&
          measurements[1].categoryWidth < measurements[2].categoryWidth,
      );
      report.measurements.push({ snugCategories: measurements });
      await page.screenshot({
        path: "evidence/snug-category-boundaries-native.png",
      });
      await choose("Blush", 5);
      await reset();
    },
  );
  await check(
    "Changing 1 / 3 / 5 / 7 / 24 columns preserves exact portrait width and height; wider rows extend the shared canvas without overlapping categories",
    async () => {
      const dimensions = () =>
        page
          .locator('[data-section-id="blush"] .portrait-photo')
          .first()
          .evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { width: r.width, height: r.height };
          });
      const baseline = await dimensions();
      for (const count of [1, 3, 5, 7, 24]) {
        await choose("Blush", count);
        const measured = await dimensions();
        assert.ok(
          Math.abs(measured.width - baseline.width) < 0.1 &&
            Math.abs(measured.height - baseline.height) < 0.1,
          JSON.stringify({ count, baseline, measured }),
        );
        const bounds = await canvas()
          .locator(".section:not([hidden])")
          .evaluateAll((els) =>
            els.map((el) => {
              const r = el.getBoundingClientRect();
              return { left: r.left, right: r.right };
            }),
          );
        for (let i = 1; i < bounds.length; i++)
          assert.ok(Math.abs(bounds[i].left - bounds[i - 1].right) < 0.1);
      }
      const wide = await canvas().evaluate((el) => ({
        plane: el.querySelector(".catalogue-plane").offsetWidth,
        viewport: el.clientWidth,
      }));
      assert.ok(wide.plane > wide.viewport);
      await canvas().evaluate((el) => {
        const grid = el.querySelector(
          '[data-section-id="blush"] .virtual-grid',
        );
        const stride = Number(grid.dataset.cardWidth) + 8;
        el.scrollLeft =
          Number(el.dataset.panOriginX) + 23 * stride - el.clientWidth / 2;
      });
      await expect
        .poll(() =>
          page
            .locator('[data-section-id="blush"] [data-row="0"] .portrait')
            .evaluateAll((els) =>
              els.some(
                (el) => Number(getComputedStyle(el).gridColumnStart) === 24,
              ),
            ),
        )
        .toBe(true);
      const last = await page
        .locator('[data-section-id="blush"] [data-row="0"] .portrait')
        .evaluateAll((els) => {
          const el = els.find(
            (el) => Number(getComputedStyle(el).gridColumnStart) === 24,
          );
          const r = el.querySelector(".portrait-photo").getBoundingClientRect();
          return { width: r.width, height: r.height };
        });
      assert.ok(
        Math.abs(last.width - baseline.width) < 0.1 &&
          Math.abs(last.height - baseline.height) < 0.1,
      );
      report.measurements.push({ fixedSize: baseline, wideCanvas: wide });
      await choose("Blush", 5);
      await reset();
    },
  );
  await check(
    "Invalid input never saves; blur restores the last count; native validation rejects out-of-range, fractional and nonnumeric values atomically",
    async () => {
      for (const invalid of ["0", "25", "2.5", "-1", ""]) {
        await input("Blush").fill(invalid);
        await input("Blush").press("Tab");
        await expect(input("Blush")).toHaveValue("5");
      }
      for (const invalid of [0, 25, 2.5, -1, "5", true, {}]) {
        let rejected = false;
        try {
          await invoke("save_settings", {
            sections: [],
            values: {
              portrait_columns_blush: invalid,
              portrait_columns_powder: 2,
            },
          });
        } catch {
          rejected = true;
        }
        assert.ok(rejected);
        assert.equal((await snapshot()).settings.portrait_columns_powder, 7);
      }
      await input("Cream").focus();
      await input("Cream").press("ArrowUp");
      await expect.poll(columns).toEqual([5, 7, 7]);
      await input("Cream").press("ArrowDown");
      await expect.poll(columns).toEqual([5, 7, 6]);
      const r = await input("Blush").boundingBox();
      await input("Blush").focus();
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      await page.mouse.wheel(0, 100);
      await settle();
      await expect(input("Blush")).toHaveValue("5");
      await reset();
    },
  );
  await check(
    "1 and 24 work at the minimum window; controls stay inside headings and dense-row virtualization keeps visible first rows",
    async () => {
      const cdp = await browser.contexts()[0].newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await settle();
      await reset();
      await choose("Blush", 1);
      await expect.poll(columns).toEqual([1, 7, 6]);
      assert.ok(
        await page.locator('[data-section-id="blush"]').evaluate((el) => {
          const section = el.getBoundingClientRect();
          return [
            ...el.querySelectorAll(
              ".section-heading input, .section-heading button",
            ),
          ].every((control) => {
            const r = control.getBoundingClientRect();
            return r.left >= section.left && r.right <= section.right;
          });
        }),
      );
      await choose("Blush", 24);
      await expect.poll(columns).toEqual([24, 7, 6]);
      const inside = await canvas()
        .locator(".section:not([hidden])")
        .evaluateAll((els) =>
          els.every((el) => {
            const r = el.getBoundingClientRect(),
              i = el.querySelector("input").getBoundingClientRect(),
              a = el
                .querySelector(".photos-per-row-control button")
                .getBoundingClientRect();
            return i.left >= r.left && a.right <= r.right && i.height >= 24;
          }),
        );
      assert.ok(inside);
      await canvas().evaluate((el) => {
        const top =
          el.querySelector(".virtual-grid").getBoundingClientRect().top -
          el.getBoundingClientRect().top;
        el.scrollTop = Number(el.dataset.panOriginY) + top + 2;
      });
      await settle();
      await expect(
        page.locator('[data-section-id="blush"] [data-row="0"]'),
      ).toHaveCount(1);
      assert.ok((await canvas().locator("[data-portrait-id]").count()) < 850);
      await reset();
      await choose("Blush", 5);
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await settle();
      await reset();
    },
  );
  await check(
    "Focus defaults to full-width automatic rows, has independent manual counts, fills Zen/resizes and restores overview counts",
    async () => {
      await page.getByRole("button", { name: "Powder", exact: true }).click();
      await expect(input("Powder")).toHaveValue("");
      await expect.poll(async () => (await columns())[0]).toBeGreaterThan(7);
      await expect(canvas()).toHaveAttribute("data-zoom-scale", "1");
      await settle();
      await assertFocusFill();
      await page.screenshot({ path: "evidence/wide-focus-category.png" });
      await choose("Powder", 9);
      await expect.poll(columns).toEqual([9]);
      await expect
        .poll(
          async () => (await snapshot()).settings.portrait_focus_columns_powder,
        )
        .toBe(9);
      assert.equal((await snapshot()).settings.portrait_columns_powder, 7);
      await page
        .getByRole("button", {
          name: "Use automatic photos per row for Powder",
          exact: true,
        })
        .click();
      await expect(input("Powder")).toHaveValue("");
      await expect.poll(async () => (await columns())[0]).toBeGreaterThan(7);
      const search = page.getByRole("textbox", {
        name: "Search portraits",
        exact: true,
      });
      await search.fill("Portrait 00");
      const wideScreen = await browser.contexts()[0].newCDPSession(page);
      await wideScreen.send("Emulation.setDeviceMetricsOverride", {
        width: 3840,
        height: 1600,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await expect.poll(columns).toEqual([33]);
      await settle();
      await assertFocusFill();
      await page.screenshot({ path: "evidence/wide-focus-sparse-4k.png" });
      await search.fill("");
      await wideScreen.send("Emulation.clearDeviceMetricsOverride");
      await settle();
      await page.getByRole("button", { name: "Enter Zen Mode" }).click();
      await expect(page.locator(".app.zen-mode")).toBeVisible();
      await settle();
      await assertFocusFill();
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
        assert.ok((await columns())[0] > 7);
        await assertFocusFill();
      }
      await page.getByRole("button", { name: "Exit Zen Mode" }).click();
      await expect(page.locator(".app.zen-mode")).toHaveCount(0);
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await settle();
      await reset();
      await expect.poll(columns).toEqual([5, 7, 6]);
      await expect
        .poll(() =>
          canvas()
            .locator(".section:not([hidden])")
            .evaluateAll((els) =>
              els.every(
                (el) => el.querySelectorAll("[data-portrait-id]").length > 0,
              ),
            ),
        )
        .toBe(true);
    },
  );
  await check(
    "Wheel and scrub zoom retain fixed 5 / 7 / 6 rows; shared panning, native canvas scrollbars, Reset and Fit still work",
    async () => {
      const r = await page
          .locator('[data-section-id="blush"] .portrait-photo')
          .first()
          .boundingBox(),
        p = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      const world = () =>
        canvas().evaluate((el, p) => {
          const r = el
              .querySelector(".catalogue-plane")
              .getBoundingClientRect(),
            s = Number(el.dataset.zoomScale);
          return { x: (p.x - r.left) / s, y: (p.y - r.top) / s };
        }, p);
      const before = await world();
      await page.mouse.move(p.x, p.y);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -300);
      await page.keyboard.up("Control");
      await expect
        .poll(async () => (await position()).scale)
        .toBeGreaterThan(1);
      await settle();
      const after = await world();
      assert.ok(
        Math.abs(before.x - after.x) < 1 && Math.abs(before.y - after.y) < 1,
      );
      assert.deepEqual(await columns(), [5, 7, 6]);
      const zoomedDimensions = () =>
        page
          .locator('[data-section-id="blush"] .portrait-photo')
          .first()
          .evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { width: r.width, height: r.height };
          });
      const zoomedBefore = await zoomedDimensions();
      const currentZoom = (await position()).scale;
      await choose("Blush", 7);
      assert.deepEqual(await columns(), [7, 7, 6]);
      const zoomedAfter = await zoomedDimensions();
      assert.ok(
        Math.abs(zoomedBefore.width - zoomedAfter.width) < 0.1 &&
          Math.abs(zoomedBefore.height - zoomedAfter.height) < 0.1,
      );
      assert.equal((await position()).scale, currentZoom);
      report.measurements.push({ zoomedBefore, zoomedAfter, currentZoom });
      await choose("Blush", 5);
      await reset();
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      await expect(canvas()).toHaveClass(/is-zoom-tool/);
      assert.equal(
        await input("Powder").evaluate((el) => getComputedStyle(el).cursor),
        "auto",
      );
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await expect(canvas()).toHaveClass(/is-scrub-dragging/);
      await page.mouse.move(p.x - 60, p.y, { steps: 8 });
      await page.mouse.up();
      await settle();
      assert.deepEqual(
        (await snapshot()).portraits,
        original.portraits,
        "Scrub zoom must not reorder cards",
      );
      assert.deepEqual(await columns(), [5, 7, 6]);
      await page.keyboard.press("Escape");
      await reset();
      await page.mouse.move(p.x, p.y);
      await page.mouse.wheel(0, 200);
      await expect.poll(async () => (await position()).y).toBeGreaterThan(0);
      assert.deepEqual((await position()).inner, [0, 0, 0]);
      await page.keyboard.down("Space");
      await expect(canvas()).toHaveClass(/is-space-pan/);
      await page.mouse.down();
      await expect(canvas()).toHaveClass(/is-space-dragging/);
      await page.mouse.move(p.x - 70, p.y - 80, { steps: 8 });
      await page.mouse.up();
      await page.keyboard.up("Space");
      assert.deepEqual(
        (await snapshot()).portraits,
        original.portraits,
        "Space-pan must not reorder cards",
      );
      await reset();
      await page
        .getByRole("button", { name: "ALL", exact: true })
        .click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Fit on Screen", exact: true })
        .click();
      await expect.poll(async () => (await position()).scale).toBe(1);
      assert.deepEqual(await columns(), [5, 7, 6]);
      const style = await canvas().evaluate((el) => ({
        x: getComputedStyle(el).overflowX,
        y: getComputedStyle(el).overflowY,
      }));
      assert.deepEqual(style, { x: "scroll", y: "scroll" });
      await canvas().evaluate((el) => {
        const plane = el.querySelector(".catalogue-plane");
        el.scrollTop =
          Number(el.dataset.panOriginY) + plane.offsetHeight - el.clientHeight;
      });
      await settle();
      assert.ok((await canvas().locator("[data-portrait-id]").count()) > 0);
      await reset();
    },
  );
  await check(
    "Auto changes only its category, search and Room navigation retain preferences, and every fixture record stays unchanged",
    async () => {
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: "Use automatic photos per row for Powder",
          exact: true,
        })
        .click();
      await expect
        .poll(async () => (await snapshot()).settings.portrait_columns_powder)
        .toBe(null);
      await expect(input("Powder")).toHaveValue("");
      await expect(input("Powder")).toHaveAttribute(
        "placeholder",
        String((await columns())[1]),
      );
      assert.equal((await columns())[0], 5);
      assert.equal((await columns())[2], 6);
      await choose("Powder", 7);
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      const search = page.getByRole("textbox", { name: "Search portraits" });
      await search.fill("no such fixture portrait");
      await expect(page.getByText("No portraits found")).toHaveCount(3);
      await search.fill("");
      await expect.poll(columns).toEqual([5, 7, 6]);
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await settle();
      assert.deepEqual(await columns(), [5, 7, 6]);
      await page.screenshot({ path: "evidence/photos-per-row-native.png" });
      const final = await snapshot();
      assert.deepEqual(final.portraits, original.portraits);
      assert.deepEqual(final.sections, original.sections);
      assert.equal(final.portraits.length, 1000);
    },
  );
  await check(
    "A full application restart restores 5 / 7 / 6 and saved Auto reset behavior without changing portraits, photos or folder metadata",
    async () => {
      await expect
        .poll(async () => {
          const s = (await snapshot()).settings;
          return [
            s.portrait_columns_blush,
            s.portrait_columns_powder,
            s.portrait_columns_cream,
          ];
        })
        .toEqual([5, 7, 6]);
      await stop();
      await start();
      assert.deepEqual(await columns(), [5, 7, 6]);
      const final = await snapshot();
      assert.deepEqual(final.portraits, original.portraits);
      assert.deepEqual(final.sections, original.sections);
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  process.exitCode = 1;
  await page?.screenshot({ path: "evidence/photos-per-row-failure.png" });
} finally {
  await stop();
  await writeFile(
    "evidence/photos-per-row-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
