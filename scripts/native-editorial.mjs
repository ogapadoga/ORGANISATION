import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/editorial-${Date.now()}`),
  port = 9370;
await mkdir(root, { recursive: true });
let child, browser, page;
const report = { status: "PENDING", root, checks: [], sizes: [], errors: [] };
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
try {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await browser.contexts()[0].setOffline(true);
  const manifest = JSON.parse(await readFile("demo/manifest.json", "utf8"));
  for (const p of manifest)
    await invoke("save_portrait", {
      input: {
        id: null,
        displayName: p.displayName,
        sectionId: p.sectionId,
        linkedFolderPath: null,
        notes: "Editorial test",
      },
      thumbnailSource: resolve("demo", p.thumbnail),
    });
  const catalogue = await invoke("load_catalogue");
  await invoke("save_settings", {
    sections: [],
    values: {
      portrait_size: 72,
      thumbnail_corner_radius: 3,
      thumbnail_overlay_enabled: false,
      thumbnail_shadow: 2,
      appearance_heading_font: "tenez",
    },
  });
  for (const [i, name] of [
    "Lunar Ritual",
    "Soft Romantic",
    "Luxury Editorial",
  ].entries()) {
    const id = await invoke("save_tag", {
      input: {
        id: null,
        name,
        description: "",
        themeId: "lunar",
        overrides: {},
        pinned: false,
      },
    });
    await invoke("assign_tags", {
      portraitIds: catalogue.portraits
        .filter((_, n) => n % 3 === i)
        .map((p) => p.id),
      tagIds: [id],
      mode: "add",
    });
  }
  await page.reload();
  await page.locator(".portrait-photo img").first().waitFor();
  const before = await invoke("load_catalogue");
  const session = await browser.contexts()[0].newCDPSession(page);
  for (const [width, height] of [
    [1672, 941],
    [1180, 720],
    [1920, 1080],
    [2560, 1440],
    [3440, 1440],
  ]) {
    await session.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator(".section")).toHaveCount(3);
    await expect(page.locator(".gallery-count")).toHaveText(
      "100 portraits · 3 sections",
    );
    await expect
      .poll(() =>
        page
          .locator(".section")
          .first()
          .evaluate((e) => Math.round(e.getBoundingClientRect().width)),
      )
      .toBeGreaterThan(200);
    await page.waitForTimeout(150);
    const geometry = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      nav: (() => {
        const r = document
          .querySelector(".toolbar nav")
          .getBoundingClientRect();
        return { width: r.width, height: r.height };
      })(),
      panels: [...document.querySelectorAll(".section")].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
      rows: [...document.querySelectorAll(".section")].map(
        (e) => e.querySelector(".virtual-row").children.length,
      ),
      images: [...document.querySelectorAll(".portrait-photo img")].map(
        (e) => ({
          loaded: e.complete && e.naturalWidth > 0,
          ratio: e.parentElement.clientWidth / e.parentElement.clientHeight,
        }),
      ),
    }));
    assert.equal(geometry.overflow, false);
    assert.equal(geometry.nav.height, 30);
    assert.equal(geometry.nav.width, 300);
    assert.equal(new Set(geometry.panels.map((p) => p.y)).size, 1);
    assert.equal(new Set(geometry.panels.map((p) => p.height)).size, 1);
    assert.ok(
      geometry.images.every(
        (p) => p.loaded && Math.abs(p.ratio - 31 / 40) < 0.025,
      ),
    );
    console.log(
      JSON.stringify({ width, ...geometry, images: geometry.images.length }),
    );
    await page.screenshot({ path: `evidence/editorial-${width}.png` });
    if (width === 1672) assert.ok(geometry.rows.every((n) => n === 6));
    for (const label of [
      "Photo Installation Mode",
      "Name Editing Mode",
      "Folder Linking Mode",
      "Settings",
      "Customise",
    ])
      await expect(
        page.getByRole("button", { name: label, exact: true }),
      ).toBeInViewport();
    await page.screenshot({ path: `evidence/editorial-${width}.png` });
    report.sizes.push({
      width,
      height,
      ...geometry,
      images: geometry.images.length,
    });
  }
  report.checks.push(
    "Five desktop sizes: aligned panels, six-across reference density, all controls visible, 31:40 images loaded offline, no horizontal overflow",
  );
  for (const name of ["Blush", "Powder", "Cream"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator(".section:visible")).toHaveCount(1);
    const panel = await page.locator(".section:visible").boundingBox();
    assert.ok(panel.width > 3000);
  }
  await page.getByRole("button", { name: "ALL", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Search portraits" })
    .fill("Amelia Hart");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option").click();
  await expect(
    page.getByRole("dialog", { name: "Portrait profile", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear search" }).click();
  assert.deepEqual(await invoke("load_catalogue"), before);
  report.checks.push(
    "All categories focus to full width; search, profile and return preserve all records and preferences",
  );
  await invoke("assign_tags", {
    portraitIds: [before.portraits[0].id],
    tagIds: before.tags.tags.map((t) => t.id),
    mode: "add",
  });
  await invoke("save_settings", {
    sections: [],
    values: { tag_chip_visibility: "three" },
  });
  await page.reload();
  await session.send("Emulation.setDeviceMetricsOverride", {
    width: 1180,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const tagged = page.getByRole("option", {
    name: before.portraits[0].displayName,
    exact: true,
  });
  await expect(tagged.locator(".tag-visible-chips .tag-chip")).toHaveCount(3);
  const panel = page.getByRole("region", {
    name: before.sections.find((s) => s.id === before.portraits[0].sectionId)
      .name,
    exact: true,
  });
  const first = await panel.locator(".virtual-row").nth(0).boundingBox();
  const second = await panel.locator(".virtual-row").nth(1).boundingBox();
  assert.ok(first.y + first.height <= second.y);
  await page.screenshot({ path: "evidence/editorial-wrapped-tags.png" });
  report.checks.push(
    "Three stacked tag chips remain visible without overlapping the next portrait row at the minimum window width",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child?.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    "evidence/editorial-native.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
