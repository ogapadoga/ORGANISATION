import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";

const root = resolve(`test-data/crop-${Date.now()}`),
  port = 9345;
await mkdir(root, { recursive: true });
await mkdir("evidence", { recursive: true });
const report = {
  status: "PENDING",
  root,
  checks: [],
  errors: [],
  clipboardFormats: [],
  layouts: [],
};
let child, browser, page, id, baseline, savedPath, savedCrop;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const powershell = (file, args = []) =>
  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-STA", "-File", resolve(file), ...args],
    { encoding: "utf8", windowsHide: true, timeout: 20000 },
  ).trim();
const clipboard = (file, mode = "bitmap", text = "clipboard text") =>
  report.clipboardFormats.push(
    powershell("scripts/crop-clipboard.ps1", [
      "-ImagePath",
      file ?? "",
      "-Mode",
      mode,
      "-Text",
      text,
    ]),
  );
const dialog = () =>
  page.getByRole("dialog", { name: "Adjust Thumbnail Photo", exact: true });
const workspace = () => page.locator(".crop-workspace");
const preview = () => page.locator(".crop-preview-image canvas");
const previewData = () => preview().evaluate((c) => c.toDataURL());
async function ready() {
  await expect(
    dialog().getByRole("button", { name: "Done", exact: true }),
  ).toBeEnabled({ timeout: 30000 });
}
async function open() {
  await page
    .getByRole("button", { name: "Actions for Crop test", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Adjust thumbnail", exact: true })
    .click();
  await expect(dialog()).toBeVisible();
  await expect(workspace()).toBeFocused();
}
async function paste(file, mode = "bitmap") {
  clipboard(file, mode);
  await workspace().focus();
  await page.keyboard.press("Control+v");
  await ready();
}
async function close() {
  await dialog().getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog()).toHaveCount(0);
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
async function start() {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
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
    .waitFor({ timeout: 20000 });
}
async function stop() {
  if (browser) {
    await browser.close();
    browser = null;
  }
  if (child) {
    child.kill();
    await new Promise((r) => setTimeout(r, 700));
    child = null;
  }
}
async function fixture(name, width, height) {
  const data = await page.evaluate(
    ({ width, height }) => {
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, "#eaa3b2");
      g.addColorStop(0.5, "#69b3c4");
      g.addColorStop(1, "#ffc357");
      x.fillStyle = g;
      x.fillRect(0, 0, width, height);
      x.fillStyle = "#273552";
      x.fillRect(width * 0.15, height * 0.18, width * 0.25, height * 0.28);
      x.fillStyle = "#fff8e9";
      x.beginPath();
      x.arc(
        width * 0.65,
        height * 0.55,
        Math.min(width, height) * 0.17,
        0,
        Math.PI * 2,
      );
      x.fill();
      x.fillStyle = "#252525";
      x.font = `${Math.max(10, width * 0.04)}px sans-serif`;
      x.fillText("CROP • Ω", width * 0.1, height * 0.9);
      return c.toDataURL();
    },
    { width, height },
  );
  const file = join(root, name + ".png");
  await writeFile(file, Buffer.from(data.split(",")[1], "base64"));
  return file;
}
function cropRow() {
  const db = new DatabaseSync(join(root, "catalogue.sqlite3"), {
    readOnly: true,
  });
  try {
    return db
      .prepare("SELECT * FROM portrait_crops WHERE portrait_id=?")
      .get(id);
  } finally {
    db.close();
  }
}
try {
  await start();
  const files = {
    wide: await fixture("wide", 1200, 600),
    tall: await fixture("tall", 400, 1200),
    square: await fixture("square", 600, 600),
    small: await fixture("small", 32, 20),
    high: await fixture("high", 4200, 2800),
  };
  const manifest = JSON.parse(await readFile("demo/manifest.json", "utf8"));
  for (const p of manifest.slice(0, 30))
    await invoke("save_portrait", {
      input: {
        id: null,
        sectionId: p.sectionId,
        displayName: p.displayName,
        notes: "preserve",
        linkedFolderPath: null,
      },
      thumbnailSource: resolve("demo", p.thumbnail),
    });
  id = await invoke("save_portrait", {
    input: {
      id: null,
      sectionId: "blush",
      displayName: "Crop test",
      notes: "keep notes",
      linkedFolderPath: null,
    },
    thumbnailSource: files.square,
  });
  await invoke("save_board", {
    input: {
      id: null,
      sectionId: "boards",
      displayName: "Keep Board",
      notes: "unchanged",
      linkedFolderPath: null,
    },
    displayTitle: "Keep Board",
    thumbnailSource: null,
  });
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await page
    .getByRole("textbox", { name: "Search portraits" })
    .fill("Crop test");
  baseline = await snapshot();
  const initialFiles = (await readdir(join(root, "thumbnails"))).sort();
  await check(
    "Real Windows bitmap clipboard paste immediately after opening, without clicking workspace",
    async () => {
      clipboard(files.wide);
      await open();
      await expect(workspace()).toBeFocused();
      await page.keyboard.press("Control+v");
      await ready();
      await expect(preview()).toBeVisible();
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === id).thumbnailPath,
        baseline.portraits.find((p) => p.id === id).thumbnailPath,
      );
      assert.equal(
        (await readdir(join(root, "thumbnails"))).length,
        initialFiles.length + 2,
      );
    },
  );
  await check(
    "Pan, wheel zoom, slider, numeric entry, functional crop handles, rotations, flips and Reset",
    async () => {
      const original = await previewData();
      await dialog()
        .getByRole("slider", { name: "Zoom", exact: true })
        .fill("180");
      await workspace().hover();
      await page.mouse.wheel(0, -100);
      await expect(dialog().getByRole("spinbutton")).not.toHaveValue("180");
      await dialog().getByRole("spinbutton").fill("200");
      await dialog().getByRole("spinbutton").press("Tab");
      const box = await workspace().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width / 2 + 40,
        box.y + box.height / 2 + 25,
        { steps: 5 },
      );
      await page.mouse.up();
      const before = await page.locator(".crop-frame").boundingBox();
      const handle = await page.locator(".crop-handle.se").boundingBox();
      await page.mouse.move(handle.x + 7, handle.y + 7);
      await page.mouse.down();
      await page.mouse.move(handle.x - 25, handle.y - 30, { steps: 5 });
      await page.mouse.up();
      const after = await page.locator(".crop-frame").boundingBox();
      assert.ok(after.width < before.width);
      assert.ok(Math.abs(after.width / after.height - 31 / 40) < 0.01);
      for (const name of [
        "Rotate Left",
        "Rotate Right",
        "Flip Horizontal",
        "Flip Vertical",
      ])
        await dialog().getByRole("button", { name, exact: true }).click();
      assert.notEqual(await previewData(), original);
      await workspace().focus();
      await page.keyboard.press("ArrowRight");
      await dialog().getByRole("button", { name: "Reset Crop" }).click();
      assert.equal(await previewData(), original);
    },
  );
  await check(
    "Registered PNG clipboard format, replacement, non-image error and normal numeric text paste",
    async () => {
      await paste(files.tall, "png");
      const before = await previewData();
      clipboard(null, "text", "150");
      await page.keyboard.press("Control+v");
      await expect(dialog().getByRole("alert")).toContainText(
        "No usable clipboard image",
      );
      assert.equal(await previewData(), before);
      const input = dialog().getByRole("spinbutton");
      await input.focus();
      await input.press("Control+a");
      await input.press("Control+v");
      await expect(input).toHaveValue("150");
      await input.press("Tab");
      await workspace().click({ button: "right" });
      clipboard(files.square);
      await dialog().getByRole("menuitem", { name: "Paste image" }).click();
      await ready();
      assert.notEqual(await previewData(), before);
    },
  );
  await check(
    "Cancel discards replacement and releases all draft files",
    async () => {
      await close();
      assert.deepEqual(await snapshot(), baseline);
      await expect
        .poll(async () => (await readdir(join(root, "thumbnails"))).sort())
        .toEqual(initialFiles);
    },
  );
  await check(
    "Drop image uses the same native pipeline and invalid data preserves the draft",
    async () => {
      await open();
      await ready();
      const data = Array.from(await readFile(files.small));
      await workspace().evaluate((el, bytes) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([new Uint8Array(bytes)], "small.png", { type: "image/png" }),
        );
        el.dispatchEvent(
          new DragEvent("drop", { bubbles: true, dataTransfer: transfer }),
        );
      }, data);
      await ready();
      const before = await previewData();
      await workspace().evaluate((el) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File(["corrupt"], "broken.png", { type: "image/png" }),
        );
        el.dispatchEvent(
          new DragEvent("drop", { bubbles: true, dataTransfer: transfer }),
        );
      });
      await expect(dialog().getByRole("alert")).toContainText("valid JPG");
      assert.equal(await previewData(), before);
      await close();
    },
  );
  await check(
    "Real native Windows file picker selects and imports a photo",
    async () => {
      await open();
      await ready();
      const beforePicker = await previewData();
      await dialog()
        .getByRole("button", { name: "Choose image", exact: true })
        .click();
      report.picker = powershell("scripts/crop-native-picker.ps1", [
        "-AppProcessId",
        String(child.pid),
        "-ImagePath",
        files.tall,
      ]);
      await expect
        .poll(previewData, { timeout: 15000 })
        .not.toEqual(beforePicker);
      await ready();
      await close();
    },
  );
  await check(
    "Fit padding and Fill, saved pixels equal live preview, only selected portrait changes",
    async () => {
      await open();
      await ready();
      await paste(files.wide);
      await dialog().getByRole("button", { name: "Fit", exact: true }).click();
      const pixel = await preview().evaluate((c) =>
        Array.from(c.getContext("2d").getImageData(0, 0, 1, 1).data),
      );
      assert.deepEqual(pixel, [238, 233, 227, 255]);
      await dialog().getByRole("button", { name: "Fill", exact: true }).click();
      await dialog()
        .getByRole("slider", { name: "Zoom", exact: true })
        .fill("170");
      await dialog()
        .getByRole("button", { name: "Rotate Right", exact: true })
        .click();
      await dialog()
        .getByRole("button", { name: "Flip Horizontal", exact: true })
        .click();
      const beforeColour = await previewData();
      await dialog().getByRole("slider", { name: "Hue" }).fill("45");
      await dialog().getByRole("slider", { name: "Saturation" }).fill("130");
      await dialog().getByRole("slider", { name: "Brightness" }).fill("85");
      assert.notEqual(await previewData(), beforeColour);
      const data = await previewData();
      await writeFile(
        join(root, "expected.png"),
        Buffer.from(data.split(",")[1], "base64"),
      );
      const lock = new DatabaseSync(join(root, "catalogue.sqlite3"));
      lock.exec("BEGIN IMMEDIATE");
      try {
        await dialog()
          .getByRole("button", { name: "Done", exact: true })
          .click();
        await expect(dialog().getByRole("alert")).toContainText(
          "could not be updated",
          { timeout: 15000 },
        );
        assert.equal(await previewData(), data);
        assert.equal(
          (await snapshot()).portraits.find((p) => p.id === id).thumbnailPath,
          baseline.portraits.find((p) => p.id === id).thumbnailPath,
        );
      } finally {
        lock.exec("ROLLBACK");
        lock.close();
      }
      report.checks.push({
        name: "Database write failure retains the draft and original portrait, then retry succeeds",
        status: "PASS",
      });
      await dialog().getByRole("button", { name: "Done", exact: true }).click();
      await expect(dialog()).toHaveCount(0, { timeout: 30000 });
      const after = await snapshot();
      savedPath = after.portraits.find((p) => p.id === id).thumbnailPath;
      assert.notEqual(
        savedPath,
        baseline.portraits.find((p) => p.id === id).thumbnailPath,
      );
      const equal = await page.evaluate(
        async ({ expected, path }) => {
          const load = (src) =>
            new Promise((resolve, reject) => {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.onload = () => resolve(img);
              img.onerror = reject;
              img.src = src;
            });
          const fileUrl = window.__TAURI_INTERNALS__.convertFileSrc(path);
          const a = await load(expected),
            b = await load(fileUrl);
          const c = document.createElement("canvas");
          c.width = 620;
          c.height = 800;
          const ctx = c.getContext("2d");
          ctx.drawImage(a, 0, 0);
          const left = ctx.getImageData(0, 0, 620, 800).data;
          ctx.clearRect(0, 0, 620, 800);
          ctx.drawImage(b, 0, 0);
          const right = ctx.getImageData(0, 0, 620, 800).data;
          return left.every((v, i) => v === right[i]);
        },
        { expected: data, path: savedPath },
      );
      assert.equal(equal, true);
      assert.deepEqual(
        after.portraits.filter((p) => p.id !== id),
        baseline.portraits.filter((p) => p.id !== id),
      );
      assert.deepEqual(after.sections, baseline.sections);
      assert.deepEqual(after.settings, baseline.settings);
      savedCrop = cropRow();
      assert.ok(savedCrop.source_path !== savedPath);
      const savedTransform = JSON.parse(savedCrop.transform_json);
      assert.equal(savedTransform.rotation, 90);
      assert.equal(savedTransform.hue, 45);
      assert.equal(savedTransform.saturation, 130);
      assert.equal(savedTransform.brightness, 85);
    },
  );
  await check(
    "Reopen retains full source and saved transforms, and Escape preserves crop",
    async () => {
      await open();
      await ready();
      await expect(dialog().getByRole("spinbutton")).toHaveValue("170");
      await expect(dialog().getByRole("slider", { name: "Hue" })).toHaveValue(
        "45",
      );
      await expect(
        dialog().getByRole("slider", { name: "Saturation" }),
      ).toHaveValue("130");
      await expect(
        dialog().getByRole("slider", { name: "Brightness" }),
      ).toHaveValue("85");
      await dialog().getByRole("button", { name: "Reset colour" }).click();
      await expect(dialog().getByRole("slider", { name: "Hue" })).toHaveValue(
        "0",
      );
      await expect(
        dialog().getByRole("button", { name: "Flip Horizontal", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await paste(files.high);
      await page.keyboard.press("Escape");
      await expect(dialog()).toHaveCount(0);
      assert.deepEqual(cropRow(), savedCrop);
    },
  );
  await check(
    "Add Portrait crop stays draft until parent Save; parent Cancel discards it",
    async () => {
      await page.getByRole("textbox", { name: "Search portraits" }).fill("");
      await page
        .getByRole("button", { name: "Section actions for Blush" })
        .click();
      await page.getByRole("menuitem", { name: "Add Portrait" }).click();
      await page
        .getByRole("button", { name: "Adjust thumbnail…", exact: true })
        .click();
      await expect(workspace()).toBeFocused();
      await expect(
        dialog().getByText("Paste your screenshot here"),
      ).toBeVisible();
      await paste(files.square);
      await dialog().getByRole("button", { name: "Done", exact: true }).click();
      await expect(dialog()).toHaveCount(0);
      await page
        .getByRole("dialog", { name: "Add portrait", exact: true })
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      assert.equal(
        (await snapshot()).portraits.length,
        baseline.portraits.length,
      );
      await page
        .getByRole("button", { name: "Section actions for Blush" })
        .click();
      await page.getByRole("menuitem", { name: "Add Portrait" }).click();
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("New cropped portrait");
      await page
        .getByRole("button", { name: "Adjust thumbnail…", exact: true })
        .click();
      await paste(files.high);
      await dialog().getByRole("button", { name: "Fit", exact: true }).click();
      await dialog()
        .getByRole("button", { name: "Rotate Left", exact: true })
        .click();
      await dialog().getByRole("button", { name: "Done", exact: true }).click();
      await page
        .getByRole("button", { name: "Save portrait", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      assert.ok(
        (await snapshot()).portraits.find(
          (p) => p.displayName === "New cropped portrait",
        )?.thumbnailPath,
      );
    },
  );
  await check(
    "Crop and retained source survive a full native app restart",
    async () => {
      await stop();
      await start();
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("Crop test");
      assert.equal(
        (await snapshot()).portraits.find((p) => p.id === id).thumbnailPath,
        savedPath,
      );
      assert.deepEqual(cropRow(), savedCrop);
      await open();
      await ready();
      await expect(dialog().getByRole("spinbutton")).toHaveValue("170");
    },
  );
  await check(
    "Reference layout, 1180×720 minimum window and Windows display scaling",
    async () => {
      // Use a real local portrait for the visual review, without changing saved data.
      await close();
      await page.getByRole("textbox", { name: "Search portraits" }).fill("");
      await open();
      await ready();
      await paste(resolve("demo", manifest[0].thumbnail));
      await page.screenshot({ path: "evidence/crop-native-scaling.png" });
      const session = await browser.contexts()[0].newCDPSession(page);
      for (const [width, height, scale] of [
        [1672, 940, 1],
        [1180, 720, 1],
        [1180, 720, 1.5],
      ]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: scale,
          mobile: false,
        });
        await page.waitForTimeout(150);
        const box = await dialog().boundingBox();
        assert.ok(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= width + 1 &&
            box.y + box.height <= height + 1,
        );
        await expect(
          dialog().getByRole("button", { name: "Done", exact: true }),
        ).toBeInViewport();
        report.layouts.push({ width, height, scale, box });
        await page.screenshot({ path: `evidence/crop-${width}-${scale}.png` });
      }
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press("Tab");
        assert.equal(
          await dialog().evaluate((el) => el.contains(document.activeElement)),
          true,
        );
      }
      await close();
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  console.error(e);
  if (page)
    await page
      .screenshot({ path: "evidence/crop-failure.png" })
      .catch(() => {});
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile("evidence/crop-native.json", JSON.stringify(report, null, 2));
}
