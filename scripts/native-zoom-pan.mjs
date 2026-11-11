import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { resetCanvasForMeasurement } from "./stress/canvas-settling.mjs";

const root = resolve(`test-data/zoom-pan-${Date.now()}`);
const port = 9394;
const executable = resolve(
  process.env.ORGANISATION_ZOOM_EXECUTABLE ??
    "src-tauri/target/debug/organisation.exe",
);
if (/[\\/]release[\\/]/.test(executable)) {
  throw new Error(
    "This interaction test requires the isolated debug executable; the release app ignores ORGANISATION_DATA_DIR.",
  );
}
const evidenceName = "zoom-pan-native";
const report = { status: "PENDING", root, executable, checks: [], errors: [] };
let child;
let browser;

try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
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
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Enter Zen Mode" }).waitFor();
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  const scroller = page
    .getByRole("region", { name: "Blush" })
    .locator(".section-scroll");
  const firstPhoto = scroller.locator(".portrait-photo").first();
  await firstPhoto.hover();
  const anchoredId = await firstPhoto.evaluate((el) =>
    el.closest(".portrait")?.getAttribute("data-portrait-id"),
  );
  assert.ok(anchoredId);
  const initialPosition = await page
    .locator(`[data-portrait-id="${anchoredId}"]`)
    .evaluate((el) => ({
      row: el.closest(".virtual-row")?.getAttribute("data-row"),
      column: el.style.gridColumn,
      columns: el.closest(".virtual-grid")?.getAttribute("data-columns"),
    }));
  const initialBox = await firstPhoto.boundingBox();
  assert.ok(initialBox);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  const anchored = page.locator(`[data-portrait-id="${anchoredId}"]`);
  const stepPosition = await anchored.evaluate((el) => ({
    row: el.closest(".virtual-row")?.getAttribute("data-row"),
    column: el.style.gridColumn,
    columns: el.closest(".virtual-grid")?.getAttribute("data-columns"),
  }));
  assert.deepEqual(stepPosition, initialPosition);
  const stepBox = await anchored.locator(".portrait-photo").boundingBox();
  assert.ok(stepBox);
  report.firstStep = {
    initialBox,
    stepBox,
    scrollTop: await page.locator(".catalogue").evaluate((el) => el.scrollTop),
    scale: await page.locator(".catalogue").getAttribute("data-zoom-scale"),
  };
  assert.ok(
    Math.abs(
      stepBox.x + stepBox.width / 2 - initialBox.x - initialBox.width / 2,
    ) < 8,
  );
  assert.ok(
    Math.abs(
      stepBox.y + stepBox.height / 2 - initialBox.y - initialBox.height / 2,
    ) < 8,
  );
  await page.mouse.wheel(0, -4000);
  await page.keyboard.up("Control");
  await expect(page.locator(".catalogue")).toHaveAttribute(
    "data-zoom-scale",
    String(1600 / 72),
  );
  const maxPosition = await anchored.evaluate((el) => ({
    row: el.closest(".virtual-row")?.getAttribute("data-row"),
    column: el.style.gridColumn,
    columns: el.closest(".virtual-grid")?.getAttribute("data-columns"),
  }));
  assert.deepEqual(maxPosition, initialPosition);
  const maxBox = await anchored.locator(".portrait-photo").boundingBox();
  assert.ok(maxBox);
  const maxCorners = await page.locator(".catalogue").evaluate((gallery) => {
    const scale = Number(gallery.getAttribute("data-zoom-scale"));
    const photo = gallery.querySelector(".portrait-photo");
    const section = gallery.querySelector(".section");
    if (!photo || !section) throw new Error("Gallery corners are unavailable");
    return {
      photo: parseFloat(getComputedStyle(photo).borderTopLeftRadius) * scale,
      section:
        parseFloat(getComputedStyle(section).borderTopLeftRadius) * scale,
    };
  });
  assert.ok(Math.abs(maxCorners.photo - 2) < 0.2, JSON.stringify(maxCorners));
  assert.ok(Math.abs(maxCorners.section - 2) < 0.2, JSON.stringify(maxCorners));
  report.maxCorners = maxCorners;
  const diamondAlignment = await anchored
    .locator(".tag-action")
    .evaluate((button) => {
      const mark = button.querySelector("svg");
      if (!mark) throw new Error("Tag diamond is unavailable");
      const box = button.getBoundingClientRect();
      const diamond = mark.getBoundingClientRect();
      return {
        x: diamond.left + diamond.width / 2 - (box.left + box.width / 2),
        y: diamond.top + diamond.height / 2 - (box.top + box.height / 2),
      };
    });
  assert.ok(
    Math.abs(diamondAlignment.x) < 0.5 && Math.abs(diamondAlignment.y) < 0.5,
    JSON.stringify(diamondAlignment),
  );
  report.diamondAlignment = diamondAlignment;
  const pointer = {
    x: initialBox.x + initialBox.width / 2,
    y: initialBox.y + initialBox.height / 2,
  };
  assert.ok(pointer.x >= maxBox.x && pointer.x <= maxBox.x + maxBox.width);
  assert.ok(pointer.y >= maxBox.y && pointer.y <= maxBox.y + maxBox.height);
  report.zoomAnchor = { pointer, initialBox, stepBox, maxBox };
  const focusedPhoto = await page
    .getByRole("region", { name: "Blush" })
    .locator(".portrait-photo")
    .first()
    .boundingBox();
  assert.ok(
    focusedPhoto && focusedPhoto.height > 1000,
    JSON.stringify(focusedPhoto),
  );
  await page.keyboard.press("F11");
  await page.getByRole("button", { name: "ALL", exact: true }).click();
  await page.keyboard.press("F11");
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  const gallery = page.locator(".catalogue");
  await expect(gallery).toHaveClass(/zoom-canvas/);
  assert.equal(
    await gallery.evaluate((el) => getComputedStyle(el).scrollbarWidth),
    "auto",
  );
  await gallery.evaluate((el) => {
    el.scrollLeft = 0;
    el.scrollTop = 0;
  });
  await page.locator(".section-scroll").evaluateAll((sections) => {
    for (const section of sections) {
      section.scrollLeft = 0;
      section.scrollTop = 0;
    }
  });
  await scroller.locator(".portrait-photo").first().waitFor();
  const before = await gallery.evaluate((el) => ({
    width: el.clientWidth,
    scrollWidth: el.scrollWidth,
    left: el.scrollLeft,
    top: el.scrollTop,
  }));
  assert.ok(before.scrollWidth > before.width + 400, JSON.stringify(before));
  const powder = page.getByRole("region", { name: "Powder" });
  const powderBefore = await powder.boundingBox();
  assert.ok(powderBefore);
  const box = await gallery.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.7);
  await page.keyboard.down("Space");
  await expect(gallery).toHaveClass(/is-space-pan/);
  const openHand = await scroller
    .locator(".portrait-photo")
    .first()
    .evaluate((el) => getComputedStyle(el).cursor);
  assert.equal(openHand, "grab");
  await page.mouse.down();
  await expect(gallery).toHaveClass(/is-space-dragging/);
  const closedFist = await scroller
    .locator(".portrait-photo")
    .first()
    .evaluate((el) => getComputedStyle(el).cursor);
  assert.equal(closedFist, "grabbing");
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.3, {
    steps: 5,
  });
  await page.mouse.up();
  const after = await gallery.evaluate((el) => ({
    left: el.scrollLeft,
    top: el.scrollTop,
  }));
  assert.ok(after.left > before.left + 100, JSON.stringify({ before, after }));
  assert.ok(after.top > before.top + 100, JSON.stringify({ before, after }));
  const nested = await scroller.evaluate((el) => ({
    left: el.scrollLeft,
    top: el.scrollTop,
  }));
  assert.deepEqual(nested, { left: 0, top: 0 });
  const powderAfter = await powder.boundingBox();
  assert.ok(
    powderAfter &&
      powderAfter.x < powderBefore.x - 100 &&
      powderAfter.y < powderBefore.y - 100,
  );
  await page.keyboard.up("Space");
  await expect(gallery).not.toHaveClass(/is-space-pan/);
  await expect(
    page.getByRole("dialog", { name: "Portrait profile" }),
  ).toHaveCount(0);
  await page.screenshot({ path: `evidence/${evidenceName}.png` });
  const catalogueSize = await page.evaluate(async () => {
    const data = await window.__TAURI_INTERNALS__.invoke("load_catalogue");
    return data.portraits.length;
  });
  await gallery.evaluate((el, count) => {
    const heading = el.querySelector(".section-heading");
    el.scrollTop =
      count > 500
        ? Math.min(100000, el.scrollHeight / 2)
        : (heading?.getBoundingClientRect().height ?? 0);
  }, catalogueSize);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const field = document.querySelector(".catalogue");
        if (!field) return false;
        const bounds = field.getBoundingClientRect();
        const cards = Array.from(field.querySelectorAll(".portrait"));
        return (
          cards.length > 0 &&
          cards.length < 80 &&
          cards.some((card) => {
            const rect = card.getBoundingClientRect();
            return rect.bottom > bounds.top && rect.top < bounds.bottom;
          })
        );
      }),
    )
    .toBe(true);
  await page.keyboard.down("Control");
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 4000);
    if ((await gallery.getAttribute("data-zoom-scale")) === String(1 / 72))
      break;
  }
  await page.keyboard.up("Control");
  await expect(page.locator(".catalogue")).toHaveAttribute(
    "data-zoom-scale",
    String(1 / 72),
  );
  // The current canvas supports zooming below 72 px. Return to 72 px to
  // independently exercise whole-field panning and base layout geometry.
  await expect
    .poll(() =>
      page.evaluate(async () =>
        Number(
          (await window.__TAURI_INTERNALS__.invoke("load_catalogue")).settings
            .portrait_size,
        ),
      ),
    )
    .toBe(1);
  await page.evaluate(async () => {
    await window.__TAURI_INTERNALS__.invoke("save_settings", {
      sections: [],
      values: { portrait_size: 72 },
    });
  });
  await page.reload();
  await expect(gallery).toHaveAttribute("data-zoom-scale", "1");
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".editorial-gallery")).toHaveClass(/zen-mode/);
  const sectionScrollers = page.locator(
    ".section:not([hidden]) .section-scroll",
  );
  assert.deepEqual(
    await sectionScrollers.evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).scrollbarWidth),
    ),
    ["none", "none", "none"],
  );
  const compactBox = await gallery.boundingBox();
  assert.ok(compactBox);
  const compactBefore = await page
    .locator(".section")
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().top),
    );
  await page.mouse.move(
    compactBox.x + compactBox.width / 2,
    compactBox.y + compactBox.height * 0.75,
  );
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(
    compactBox.x + compactBox.width / 2,
    compactBox.y + compactBox.height * 0.25,
    { steps: 5 },
  );
  await page.mouse.up();
  await page.keyboard.up("Space");
  const compactScrollTops = await sectionScrollers.evaluateAll((elements) =>
    elements.map((element) => element.scrollTop),
  );
  assert.deepEqual(compactScrollTops, [0, 0, 0]);
  const compactAfter = await page
    .locator(".section")
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().top),
    );
  const deltas = compactAfter.map((top, index) => compactBefore[index] - top);
  assert.ok(
    deltas.every((delta) => delta > 100),
    JSON.stringify(deltas),
  );
  assert.ok(Math.max(...deltas) - Math.min(...deltas) < 1);
  report.compactSpacePan = { innerOffsets: compactScrollTops, deltas };
  report.compactMeasurementReset = await resetCanvasForMeasurement(gallery);
  await page.locator(".section-scroll").evaluateAll((sections) => {
    for (const section of sections) {
      section.scrollLeft = 0;
      section.scrollTop = 0;
    }
  });
  const blushPanel = page.getByRole("region", { name: "Blush" });
  const powderPanel = page.getByRole("region", { name: "Powder" });
  const panelBefore = await blushPanel.boundingBox();
  const powderBeforeZoom = await powderPanel.boundingBox();
  const headingBefore = await blushPanel
    .locator(".section-heading")
    .boundingBox();
  assert.ok(panelBefore && powderBeforeZoom && headingBefore);
  const firstTwoPhotos = await blushPanel
    .locator('.virtual-row[data-row="0"] .portrait-photo')
    .first()
    .evaluate((photo) => {
      const next = photo
        .closest(".portrait")
        ?.nextElementSibling?.querySelector(".portrait-photo");
      if (!next) throw new Error("Adjacent portrait is unavailable");
      const left = photo.getBoundingClientRect();
      const right = next.getBoundingClientRect();
      return right.left - left.right;
    });
  assert.ok(
    Math.abs(firstTwoPhotos - 8) < 0.2,
    `Thumbnail gap: ${firstTwoPhotos}`,
  );
  report.thumbnailGap = firstTwoPhotos;
  const nameSpacing = await blushPanel
    .locator(".portrait-name")
    .first()
    .evaluate((name) => parseFloat(getComputedStyle(name).paddingTop));
  assert.ok(Math.abs(nameSpacing - 2.4) < 0.05, `Name spacing: ${nameSpacing}`);
  report.nameSpacing = nameSpacing;
  const baseGap = powderBeforeZoom.x - panelBefore.x - panelBefore.width;
  const expectedGap = 0;
  assert.ok(Math.abs(baseGap - expectedGap) < 0.2, `Column gap: ${baseGap}`);
  report.baseColumnGap = baseGap;
  await blushPanel.locator(".portrait-photo").first().hover();
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await expect(gallery).toHaveAttribute("data-zoom-scale", String(80 / 72));
  const panelAfter = await blushPanel.boundingBox();
  const powderAfterZoom = await powderPanel.boundingBox();
  const headingAfter = await blushPanel
    .locator(".section-heading")
    .boundingBox();
  assert.ok(panelAfter && powderAfterZoom && headingAfter);
  const zoomFactor = 80 / 72;
  assert.ok(Math.abs(panelAfter.width / panelBefore.width - zoomFactor) < 0.01);
  assert.ok(
    Math.abs(
      (powderAfterZoom.x - panelAfter.x) /
        (powderBeforeZoom.x - panelBefore.x) -
        zoomFactor,
    ) < 0.01,
  );
  assert.ok(
    Math.abs(headingAfter.height / headingBefore.height - zoomFactor) < 0.01,
  );
  report.wholeCanvasZoom = {
    panelWidth: [panelBefore.width, panelAfter.width],
    panelSpacing: [
      powderBeforeZoom.x - panelBefore.x,
      powderAfterZoom.x - panelAfter.x,
    ],
    headingHeight: [headingBefore.height, headingAfter.height],
  };
  await page.screenshot({ path: "evidence/whole-canvas-zoom.png" });
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Control");
  await expect(gallery).toHaveAttribute("data-zoom-scale", "1");
  await scroller.locator(".portrait").first().click();
  report.postClick = await page.evaluate(() => ({
    selected: document
      .querySelector('.portrait[aria-selected="true"]')
      ?.getAttribute("data-portrait-id"),
    size: document.querySelector(".catalogue")?.getAttribute("style"),
    panClass: document.querySelector(".catalogue")?.className,
  }));
  await expect(
    page.getByRole("dialog", { name: "Portrait profile" }),
  ).toBeVisible();
  report.before = before;
  report.after = after;
  report.checks.push(
    "1600 px portrait zoom",
    "portrait stays in its original row and column while zooming",
    "first zoom step keeps the hovered portrait under the pointer",
    "focused photo exceeds 1000 px height",
    "portrait and column corners stay near 2 screen pixels at maximum zoom",
    "tag diamond stays centered in its button at maximum zoom",
    "oversized portrait field has horizontal overflow in All view",
    "open hand changes to closed fist while dragging",
    "Space drag moves the entire field, including other columns, without scrolling inside a thumbnail or opening a profile",
    "deep canvas scrolling keeps only nearby portrait rows mounted",
    "Space release restores normal card clicks",
    "shared Space drag moves all three columns with zero inner offsets",
    "1 px minimum zoom and explicit 72 px base layout",
    "the three panels, headings, and inter-column spacing scale together",
    "columns touch at base size",
    "adjacent thumbnails have an 8 px horizontal gap",
    "the name starts 2.4 px below its thumbnail",
    "Zen Mode remains active",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child?.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    `evidence/${evidenceName}.json`,
    JSON.stringify(report, null, 2),
  );
}

console.log(JSON.stringify(report, null, 2));
