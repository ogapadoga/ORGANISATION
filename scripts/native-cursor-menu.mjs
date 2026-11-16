import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/cursor-menu-${Date.now()}`),
  port = 9421;
const report = {
  status: "PENDING",
  root,
  checks: [],
  errors: [],
  placements: [],
};
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const menu = () => page.getByRole("menu");
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function point(last = false) {
  const points = await page
    .locator("[data-portrait-id] .portrait-photo")
    .evaluateAll((photos) =>
      photos.flatMap((photo) => {
        const r = photo.getBoundingClientRect();
        const canvas = photo.closest(".catalogue");
        if (canvas) {
          const viewport = canvas.getBoundingClientRect();
          if (
            r.left < viewport.left ||
            r.right > viewport.left + canvas.clientWidth ||
            r.top < viewport.top ||
            r.bottom > viewport.top + canvas.clientHeight
          )
            return [];
        }
        if (
          !r.width ||
          !r.height ||
          r.left < 5 ||
          r.right > innerWidth - 5 ||
          r.top < 165 ||
          r.bottom > innerHeight - 25
        )
          return [];
        const card = photo.closest("[data-portrait-id]");
        // Floating Navigator is a real foreground surface, not a portrait target.
        if(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest("[data-portrait-id]")!==card)return [];

        return [
          {
            id: card.dataset.portraitId,
            name: card.getAttribute("aria-label"),
            x: r.left + r.width / 2,
            y: r.top + r.height / 2,
          },
        ];
      }),
    );
  assert.ok(points.length, "No portrait photo is fully visible");
  return last ? points.at(-1) : points[0];
}
async function verifyAt(point) {
  await expect(menu()).toHaveCount(1);
  await expect(menu()).toHaveAccessibleName(`Actions for ${point.name}`);
  const box = await menu().boundingBox();
  const viewport = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
  }));
  assert.ok(box.width > 200 && box.height > (point.name === "View" ? 50 : 200));
  assert.ok(box.x >= 7 && box.y >= 7);
  assert.ok(box.x + box.width <= viewport.width - 7);
  assert.ok(box.y + box.height <= viewport.height - 7);
  const distanceToSide = Math.min(
    Math.abs(box.x - point.x - 6),
    Math.abs(box.x + box.width - point.x + 6),
  );
  assert.ok(
    distanceToSide < 2,
    `Menu is not beside the pointer: ${JSON.stringify({ point, box })}`,
  );
  report.placements.push({ point, box, viewport });
}
async function rightClick(point) {
  await page.mouse.click(point.x, point.y, { button: "right" });
  await verifyAt(point);
}
async function dismiss() {
  await page.keyboard.press("Escape");
  await expect(menu()).toHaveCount(0);
}

try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  const env = { ...process.env };
  delete env.ORGANISATION_SEED;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) {
        ready = true;
        break;
      }
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  page = context.pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await context.setOffline(true);
  const initial = await snapshot();
  const person = initial.portraits[0];
  const tagId = await invoke("save_tag", {
    input: {
      id: null,
      name: "Cursor menu collection",
      themeId: "lunar",
      description: "",
      overrides: {},
      pinned: false,
    },
  });
  await invoke("assign_tags", {
    portraitIds: [person.id],
    tagIds: [tagId],
    mode: "add",
  });
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  const before = await snapshot();
  await check(
    "View / Fit on Screen follows every blank-canvas right click, including a second click while the menu is open",
    async () => {
      const canvas = page.locator(".catalogue");
      await canvas.evaluate((el) => {
        el.scrollLeft = Number(el.dataset.panOriginX) - 300;
        el.scrollTop = Number(el.dataset.panOriginY) - 160;
      });
      const box = await canvas.boundingBox();
      await rightClick({ x: box.x + 50, y: box.y + 55, name: "View" });
      await rightClick({ x: box.x + 440, y: box.y + 70, name: "View" });
      await dismiss();
      const heading = await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .boundingBox();
      await rightClick({
        x: heading.x + heading.width / 2,
        y: heading.y + heading.height / 2,
        name: "View",
      });
      await dismiss();
    },
  );
  await check(
    "View menu flips beside the cursor at canvas edges, stays bounded after resizing and anchors keyboard invocation to All",
    async () => {
      const cdp = await context.newCDPSession(page);
      for (const [width, height] of [
        [1440, 900],
        [1180, 720],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await page.locator(".catalogue").evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
          el.scrollTop = el.scrollHeight;
        });
        const r = await page.locator(".catalogue").evaluate((el) => {
          const box = el.getBoundingClientRect();
          return {
            x: box.left + el.clientWidth - 20,
            y: box.top + el.clientHeight - 20,
          };
        });
        await rightClick({ ...r, name: "View" });
        await page.screenshot({ path: "evidence/view-menu-cursor-native.png" });
        await dismiss();
      }
      const all = page.getByRole("button", { name: "ALL", exact: true });
      await all.focus();
      await page.keyboard.press("Shift+F10");
      const r = await all.boundingBox();
      await verifyAt({ x: r.x, y: r.y + r.height, name: "View" });
      await page.keyboard.press("Enter");
      await expect(page.locator(".catalogue")).toHaveAttribute(
        "data-zoom-scale",
        "1",
      );
      await expect(menu()).toHaveCount(0);
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      // Portrait interaction checks need usable card targets. Reset now fits
      // all 1,000 fixture cards; original-zoom Fit restores their normal density.
      await page
        .getByRole("button", { name: "ALL", exact: true })
        .click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Fit on Screen", exact: true })
        .click();
      await expect(page.locator(".catalogue")).toHaveAttribute(
        "data-zoom-scale",
        "1",
      );
    },
  );
  await check(
    "Portrait right-click menus appear beside the actual pointer, not in the window centre",
    async () => {
      await rightClick(await point());
      await page.screenshot({ path: "evidence/cursor-menu-native.png" });
      await dismiss();
    },
  );
  await check(
    "A second right click on another portrait replaces the open menu at the new pointer position",
    async () => {
      const first = await point(),
        second = await point(true);
      assert.notEqual(first.id, second.id);
      await rightClick(first);
      // The next photo is near the bottom/right, outside the current menu.
      await rightClick(second);
      await dismiss();
    },
  );
  await check(
    "Keyboard context menus anchor to the portrait; actions remain usable and restore focus",
    async () => {
      const target = await point();
      const card = page.locator(`[data-portrait-id="${target.id}"]`);
      await card.focus();
      await page.keyboard.press("Shift+F10");
      await expect(menu()).toHaveAccessibleName(`Actions for ${target.name}`);
      const cardBox = await card.boundingBox(),
        menuBox = await menu().boundingBox();
      assert.ok(Math.abs(menuBox.x - cardBox.x - 30) < 2);
      await page.keyboard.press("ArrowUp");
      await expect(
        page.getByRole("menuitem", { name: "Delete card", exact: true }),
      ).toBeFocused();
      await dismiss();
      await expect(card).toBeFocused();
      await rightClick(target);
      await page
        .getByRole("menuitem", { name: "Manage collections", exact: true })
        .click();
      const manage = page.getByRole("dialog", {
        name: "Manage collections",
        exact: true,
      });
      await expect(manage).toBeVisible();
      await manage
        .getByRole("button", { name: "Close dialog", exact: true })
        .click();
      await expect(menu()).toHaveCount(0);
    },
  );
  await check(
    "Zoomed and Space-panned portraits use window coordinates for their menus",
    async () => {
      const initialScale = Number(
        await page.locator(".catalogue").getAttribute("data-zoom-scale"),
      );
      const target = await point();
      await page.mouse.move(target.x, target.y);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -300);
      await page.keyboard.up("Control");
      await expect
        .poll(async () =>
          Number(
            await page.locator(".catalogue").getAttribute("data-zoom-scale"),
          ),
        )
        .toBeGreaterThan(initialScale);
      await page.mouse.move(700, 400);
      await page.keyboard.down("Space");
      await page.mouse.down();
      await page.mouse.move(640, 350, { steps: 8 });
      await page.mouse.up();
      await page.keyboard.up("Space");
      await page
        .locator(".catalogue")
        .evaluate((canvas) =>
          canvas.dispatchEvent(new Event("organisation:stop-pan")),
        );
      await rightClick(await point());
      await dismiss();
    },
  );
  await check(
    "Menus stay beside portraits and inside the minimum window, including lower/right-edge clicks and resize",
    async () => {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await rightClick(await point(true));
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const resized = await menu().boundingBox();
      assert.ok(
        resized.x >= 7 &&
          resized.y >= 7 &&
          resized.x + resized.width <= 1173 &&
          resized.y + resized.height <= 713,
      );
      await dismiss();
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await rightClick(await point(true));
      await dismiss();
      await cdp.send("Emulation.clearDeviceMetricsOverride");
    },
  );
  await check(
    "Themed collection portraits use the same cursor menus; all portrait and tag metadata is preserved",
    async () => {
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      const card = page.locator(`[data-portrait-id="${person.id}"]`).first();
      await card.focus();
      await page.keyboard.press("Enter");
      const profile = page.getByRole("dialog", {
        name: "Portrait profile",
        exact: true,
      });
      await profile
        .getByRole("button", {
          name: "Open Cursor menu collection collection",
          exact: true,
        })
        .click();
      await page
        .getByRole("heading", { name: "Cursor menu collection", exact: true })
        .waitFor();
      await rightClick(await point());
      await dismiss();
      const final = await snapshot();
      assert.deepEqual(final.portraits, before.portraits);
      assert.deepEqual(final.sections, before.sections);
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  await page
    ?.screenshot({ path: "evidence/cursor-menu-failure.png" })
    .catch(() => {});
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/cursor-menu-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
