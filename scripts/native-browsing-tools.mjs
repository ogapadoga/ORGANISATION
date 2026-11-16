import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve(`test-data/browsing-tools-${Date.now()}`);
let port = 9484;
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const css = (selector, property) =>
  page
    .locator(selector)
    .filter({ visible: true })
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
async function launch(seed = false) {
  port += 1;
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
  await page.locator(".catalogue").waitFor();
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exit = new Promise((r) => child.once("exit", r));
    child.kill();
    await exit;
  }
  child = undefined;
}
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function portraits() {
  await page
    .getByRole("button", { name: /^[←‹]? ?Portraits$/, exact: true })
    .click();
  await page.locator(".catalogue").waitFor();
}

const nav = () =>
  page.getByRole("complementary", { name: "Canvas Navigator", exact: true });
const camera = () =>
  page.locator(".catalogue").evaluate((el) => ({
    top: el.scrollTop,
    left: el.scrollLeft,
    scale: el.dataset.zoomScale,
    framed: el.dataset.framed,
    mounted: el.querySelectorAll("[data-portrait-id]").length,
  }));
try {
  await mkdir(root, { recursive: true });
  await launch(true);
  const before = await snapshot();
  await check(
    "Navigator is visible and moves a virtualized 1000-record canvas without changing zoom or data",
    async () => {
      await expect(nav()).toBeVisible();
      const initial = await camera();
      const map = nav().getByRole("group", {
          name: "Navigate portrait canvas",
        }),
        r = await map.boundingBox();
      await map.click({ position: { x: r.width / 2, y: r.height * 0.85 } });
      await expect
        .poll(async () => (await camera()).top)
        .toBeGreaterThan(initial.top);
      assert.equal((await camera()).scale, initial.scale);
      const box = await nav()
        .locator("[data-navigator-viewport]")
        .boundingBox();
      const beforeDrag = await camera();
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.mouse.down();
      assert.ok(
        Math.abs((await camera()).top - beforeDrag.top) < 1,
        "Grabbing the viewport rectangle must not jump",
      );
      await page.mouse.move(
        box.x + box.width * 0.3,
        box.y + box.height * 0.3 + 3,
        { steps: 4 },
      );
      await page.mouse.up();
      await expect
        .poll(async () => (await camera()).top)
        .toBeGreaterThan(beforeDrag.top);
      assert.ok((await camera()).mounted < 300);
      assert.deepEqual((await snapshot()).portraits, before.portraits);
      await map.focus();
      const at = await camera();
      await page.keyboard.press("ArrowUp");
      await expect.poll(async () => (await camera()).top).toBeLessThan(at.top);
      await page.keyboard.press("Home");
      await expect.poll(async () => (await camera()).framed).toBe("true");
    },
  );
  await check(
    "Navigator size, hide/show, focus and dark palette apply and persist",
    async () => {
      const size = nav().getByRole("slider", { name: "Navigator size" });
      await size.focus();
      await size.press("End");
      await expect
        .poll(async () => (await snapshot()).settings.navigator_width)
        .toBe(360);
      await nav().getByRole("button", { name: "Hide Navigator" }).click();
      await expect(nav()).toHaveCount(0);
      await page
        .getByRole("button", { name: "Navigator", exact: true })
        .click();
      await expect(nav()).toBeVisible();
      await page.getByRole("button", { name: "Powder", exact: true }).click();
      await expect(nav().locator(".navigator-legend span")).toHaveCount(1);
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      assert.equal(
        await css(".canvas-navigator", "color"),
        "rgb(230, 230, 230)",
      );
      await page.screenshot({ path: "evidence/browsing-navigator.png" });
      await page.reload();
      await page.locator(".catalogue").waitFor();
      await expect(nav()).toBeVisible();
      assert.equal((await snapshot()).settings.navigator_width, 360);
    },
  );

  const current = await snapshot(),
    rows = current.portraits.filter((p) => p.sectionId === "powder");
  const generated = await page.evaluate(() => {
    const bytes = (c) =>
      Array.from(
        Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (v) =>
          v.charCodeAt(0),
        ),
      );
    const original = document.createElement("canvas");
    original.width = 1200;
    original.height = 1800;
    const ctx = original.getContext("2d");
    ctx.fillStyle = "#6799ba";
    ctx.fillRect(0, 0, 1200, 1800);
    ctx.fillStyle = "#d4ab77";
    ctx.fillRect(200, 200, 800, 1400);
    const thumb = document.createElement("canvas");
    thumb.width = 620;
    thumb.height = 800;
    thumb.getContext("2d").drawImage(original, 0, 0, 620, 800);
    return { original: bytes(original), thumb: bytes(thumb) };
  });
  const imported = await invoke("crop_import", {
    kind: "bytes",
    bytes: generated.original,
  });
  await invoke("crop_commit", {
    id: rows[0].id,
    crop: {
      token: imported.token,
      png: generated.thumb,
      transform: {
        zoom: 1,
        x: 0,
        y: 0,
        rotation: 0,
        flipX: false,
        flipY: false,
        mode: "fill",
        frame: 0.84,
        hue: 0,
        saturation: 100,
        brightness: 100,
      },
    },
  });
  await invoke("crop_release", { token: imported.token });
  await invoke("save_portrait_image_bytes", {
    input: {
      id: rows[1].id,
      sectionId: rows[1].sectionId,
      displayName: rows[1].displayName,
      notes: rows[1].notes,
      linkedFolderPath: rows[1].linkedFolderPath,
    },
    bytes: generated.thumb,
  });
  await page.reload();
  await page.locator(".catalogue").waitFor();
  const reviewBefore = await snapshot();
  await check(
    "Review loads the stored original, keyboard navigation labels legacy previews and handles missing photos",
    async () => {
      await page
        .getByRole("button", { name: "Review portraits", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Portrait review",
        exact: true,
      });
      await expect(dialog.getByText(/Original photo/)).toBeVisible();
      await expect
        .poll(() =>
          dialog.locator(".review-stage img").evaluate((el) => el.naturalWidth),
        )
        .toBe(1200);
      assert.equal(await css(".review-stage img", "filter"), "none");
      await page.screenshot({ path: "evidence/browsing-review-original.png" });
      await page.keyboard.press("ArrowRight");
      await expect(dialog.getByText(/Thumbnail preview/)).toBeVisible();
      await page.keyboard.press("End");
      await expect(
        dialog.getByText("No photo available", { exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Home");
      await expect(dialog.getByText(/Original photo/)).toBeVisible();
      await dialog
        .getByRole("button", { name: "Show details", exact: true })
        .click();
      await expect(dialog.locator(".review-details")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    },
  );
  await check(
    "Review fullscreen and close restore the previous window/canvas state without editing portraits",
    async () => {
      const view = await camera();
      await page
        .getByRole("button", { name: "Review portraits", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Portrait review",
        exact: true,
      });
      await dialog
        .getByRole("button", { name: "Full screen", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: "Leave full screen", exact: true }),
      ).toBeVisible();
      await dialog
        .getByRole("button", { name: "Close review", exact: true })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(".editorial-gallery")).not.toHaveClass(
        /zen-mode/,
      );
      await expect
        .poll(async () => Math.abs((await camera()).top - view.top))
        .toBeLessThan(2);
      assert.deepEqual((await snapshot()).portraits, reviewBefore.portraits);
    },
  );
  await check(
    "Portrait profile and right-click menu open review at the clicked person",
    async () => {
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      const target = page.locator(`[data-portrait-id="${rows[0].id}"]`);
      await target.focus();
      await page.keyboard.press("Enter");
      await page
        .getByRole("button", { name: "Review photo", exact: true })
        .click();
      await expect(
        page
          .getByRole("dialog", { name: "Portrait review" })
          .getByRole("heading", { name: rows[0].displayName, exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await target.click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Review photo", exact: true })
        .click();
      await expect(
        page.getByRole("dialog", { name: "Portrait review" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Collection review follows its local search and sort rather than a stale source roster",
    async () => {
      const tag = await invoke("save_tag", {
        input: {
          id: null,
          name: "Review scope test",
          description: "",
          themeId: "minimal",
          overrides: {},
          pinned: false,
        },
      });
      await invoke("assign_tags", {
        portraitIds: rows.slice(0, 7).map((p) => p.id),
        tagIds: [tag],
        mode: "add",
      });
      await page.reload();
      await page.locator(".catalogue").waitFor();
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Enter Review scope test", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Search collection people" })
        .fill(rows[2].displayName);
      await page
        .getByRole("button", { name: "Review portraits", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Portrait review",
        exact: true,
      });
      await expect(dialog.getByText("1 / 1", { exact: true })).toBeVisible();
      await expect(
        dialog.getByRole("heading", { name: rows[2].displayName, exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("textbox", { name: "Search collection people" }).fill("");
      await page
        .getByRole("combobox", { name: "Sort", exact: true })
        .selectOption("reverse");
      await page
        .getByRole("button", { name: "Review portraits", exact: true })
        .click();
      await expect(dialog.getByText("1 / 7", { exact: true })).toBeVisible();
      await expect(
        dialog.getByRole("heading", { name: rows[6].displayName, exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "← Back to Room", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
    },
  );

  const sidebarBefore = await snapshot();
  await check(
    "Sidebar dragging, Escape cancellation and keyboard bounds persist without changing the roster",
    async () => {
      const handle = page.getByRole("separator", {
        name: "Resize sidebar",
        exact: true,
      });
      const beforeWidth = await page
        .locator(".gallery-sidebar")
        .evaluate((el) => el.getBoundingClientRect().width);
      const c = await camera();
      const box = await handle.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + 30);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 60, box.y + 30, {
        steps: 8,
      });
      await page.mouse.up();
      await expect
        .poll(async () => (await snapshot()).settings.sidebar_width)
        .toBe(Math.round(beforeWidth + 60));
      assert.equal((await camera()).scale, c.scale);
      const resized = await snapshot(),
        saved = resized.settings.sidebar_width;
      const b = await handle.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + 30);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + 35, b.y + 30, { steps: 4 });
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect
        .poll(async () => (await snapshot()).settings.sidebar_width)
        .toBe(saved);
      await handle.focus();
      await page.keyboard.press("End");
      await expect
        .poll(async () => (await snapshot()).settings.sidebar_width)
        .toBe(420);
      await page.keyboard.press("Home");
      await expect
        .poll(async () => (await snapshot()).settings.sidebar_width)
        .toBe(180);
      assert.deepEqual((await snapshot()).portraits, sidebarBefore.portraits);
    },
  );
  await check(
    "Collapse expands the canvas, keeps grid-top alignment, and remembers collapsed state across restart",
    async () => {
      const width = await page
        .locator(".catalogue")
        .evaluate((el) => el.clientWidth);
      await page
        .getByRole("button", { name: "Collapse sidebar", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Expand sidebar", exact: true }),
      ).toBeVisible();
      assert.equal(
        await page
          .locator(".gallery-sidebar")
          .evaluate((el) => el.getBoundingClientRect().width),
        56,
      );
      assert.ok(
        (await page.locator(".catalogue").evaluate((el) => el.clientWidth)) >
          width,
      );
      assert.equal(
        await page
          .locator(".gallery-sidebar-rail")
          .evaluate((el) => el.getBoundingClientRect().top),
        await page
          .locator(".catalogue")
          .evaluate((el) => el.getBoundingClientRect().top),
      );
      await expect
        .poll(async () => (await snapshot()).settings.sidebar_collapsed)
        .toBe(true);
      await page.screenshot({
        path: "evidence/browsing-sidebar-collapsed.png",
      });
      await stop();
      await launch();
      await expect(
        page.getByRole("button", { name: "Expand sidebar", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Expand sidebar", exact: true })
        .click();
      await expect(
        page.getByRole("separator", { name: "Resize sidebar", exact: true }),
      ).toHaveAttribute("aria-valuenow", "180");
      await page
        .getByRole("separator", { name: "Resize sidebar", exact: true })
        .dblclick();
      await expect
        .poll(async () => (await snapshot()).settings.sidebar_width)
        .toBeGreaterThan(180);
    },
  );
  await check(
    "Expanded controls remain usable at 1180×720 in Light and Dark themes",
    async () => {
      await page.setViewportSize({ width: 1180, height: 720 });
      await expect(
        page.getByRole("button", { name: "Review portraits", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Navigator", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Collapse sidebar", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await page.screenshot({ path: "evidence/browsing-minimum-light.png" });
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await page.screenshot({ path: "evidence/browsing-minimum-dark.png" });
      assert.deepEqual((await snapshot()).portraits, sidebarBefore.portraits);
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  process.exitCode = 1;
  await page
    ?.screenshot({ path: "evidence/browsing-tools-failure.png" })
    .catch(() => {});
  console.error(e);
} finally {
  await stop();
  await writeFile(
    "evidence/browsing-tools-native.json",
    JSON.stringify(report, null, 2),
  );
}
