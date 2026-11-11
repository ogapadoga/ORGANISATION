import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/room-background-${Date.now()}`);
const port = 9397;
const report = { status: "PENDING", root };
let browser;
let child;
let page;
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "50",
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
  page = browser.contexts()[0].pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 10000 });
  const source = resolve("reference/organisation-reference.png");
  const imageName = await page.evaluate(
    (path) =>
      window.__TAURI_INTERNALS__.invoke("import_room_background", { path }),
    source,
  );
  assert.match(imageName, /^[0-9a-f-]+\.png$/);
  await page.evaluate(
    (backgroundImage) =>
      window.__TAURI_INTERNALS__.invoke("save_tag", {
        input: {
          id: null,
          name: "Test Room",
          description: "",
          themeId: "romantic",
          overrides: {
            backgroundImage,
            backgroundX: 20,
            backgroundY: 70,
            backgroundZoom: 160,
            backgroundDim: 45,
          },
          pinned: false,
        },
      }),
    imageName,
  );
  await page.reload();
  await page.getByRole("button", { name: "Room", exact: true }).click();
  const doorway = page.getByRole("button", { name: "Enter Test Room" });
  await expect
    .poll(() =>
      doorway
        .locator(".room-door-art")
        .evaluate((el) => getComputedStyle(el).backgroundImage),
    )
    .toContain("asset.localhost");
  await doorway.click();
  report.loaded = await page.evaluate(async () => {
    const data = await window.__TAURI_INTERNALS__.invoke("load_catalogue");
    return {
      backgroundRoot: data.tags?.backgroundRoot,
      overrides: data.tags?.tags?.find((tag) => tag.name === "Test Room")
        ?.overrides,
    };
  });
  const backdrop = page.locator("main.tag-world .room-backdrop img");
  await expect(backdrop).toBeVisible();
  await expect
    .poll(() => backdrop.evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Background", exact: true }).click();
  const crop = page.locator(".room-background-crop");
  await expect(crop).toBeVisible();
  const x = page.getByRole("slider", { name: "Image position X" });
  await expect(x).toHaveValue("20");
  const box = await crop.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2);
  await page.mouse.up();
  await expect(x).not.toHaveValue("20");
  const newX = Number(await x.inputValue());
  await page.screenshot({ path: "evidence/room-background-editor.png" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("main.tag-world .room-backdrop img")).toBeVisible();
  const snapshot = await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("load_tags"),
  );
  const saved = snapshot.tags.find((tag) => tag.name === "Test Room");
  assert.equal(saved.overrides.backgroundImage, imageName);
  assert.equal(saved.overrides.backgroundX, newX);
  assert.ok(snapshot.backgroundRoot);
  await page.screenshot({ path: "evidence/room-background-native.png" });
  report.status = "PASS";
  report.imageName = imageName;
  report.crop = saved.overrides;
  report.portraitCount = 50;
  console.log(
    "PASS native Room background import, crop, preview and persistence",
  );
} catch (error) {
  report.status = "FAIL";
  report.error = String(error);
  report.pageUrl = page?.url();
  report.pageText = await page
    ?.locator("body")
    .innerText()
    .catch(() => "unavailable");
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null && !child.killed) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/room-background-native.json",
    JSON.stringify(report, null, 2),
  );
}
