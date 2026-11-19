import { unlockDeleteWord } from "./delete-word-helper.mjs";
import { installDeleteWordHandler } from "./delete-word-helper.mjs";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(`test-data/delete-category-${Date.now()}`),
  port = 9411;
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
async function launch(seed = false) {
  const environment = { ...process.env };
  delete environment.ORGANISATION_SEED;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...environment,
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
      if (ready) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  await installDeleteWordHandler(page);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "ALL", exact: true }).waitFor();
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await new Promise((done) => setTimeout(done, 1000));
}
async function menu(name, keyboard = false) {
  const button = page
    .getByRole("navigation", { name: "Section focus" })
    .getByRole("button", { name, exact: true });
  if (keyboard) {
    await button.focus();
    await page.keyboard.press("Shift+F10");
  } else await button.click({ button: "right" });
}
const dialog = () =>
  page.getByRole("dialog", { name: "Delete column?", exact: true });
async function layout(count) {
  const measurements = await page
    .locator(".catalogue-plane")
    .evaluate((plane) => {
      const box = plane.getBoundingClientRect();
      const sections = Array.from(
        plane.querySelectorAll(".section:not([hidden])"),
      ).map((section) => {
        const r = section.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width };
      });
      return { width: box.width, left: box.left, right: box.right, sections };
    });
  assert.equal(measurements.sections.length, count);
  const first = measurements.sections[0],
    last = measurements.sections.at(-1);
  assert.ok(
    Math.abs(first.left - measurements.left) < 2 &&
      Math.abs(last.right - measurements.right) < 2,
  );
  for (const section of measurements.sections)
    assert.ok(Math.abs(section.width - first.width) < 2);
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  const linked = join(root, "Linked Ω folder");
  await mkdir(linked);
  const sentinel = join(linked, "keep.txt");
  await writeFile(sentinel, "Never delete or move this file");
  await launch(true);
  const initial = await snapshot(),
    sample = initial.portraits.find((p) => p.sectionId === "blush");
  await invoke("save_portrait", {
    input: {
      id: sample.id,
      sectionId: sample.sectionId,
      displayName: sample.displayName,
      notes: sample.notes,
      linkedFolderPath: linked,
    },
    thumbnailSource: null,
  });
  await page.reload();
  await expect
    .poll(
      async () =>
        (await snapshot()).portraits.find(
          (portrait) => portrait.id === sample.id,
        ).lastFolderStatus,
    )
    .toBe("available");
  const before = await snapshot();
  await menu("Blush");
  await page
    .getByRole("menuitem", { name: "Delete column", exact: true })
    .click();
  await unlockDeleteWord(page);
  await expect(dialog()).toBeVisible();
  await expect(
    dialog().getByRole("button", { name: "Delete column", exact: true }),
  ).toBeDisabled();
  await expect(dialog().getByText(/No files will be deleted/)).toBeVisible();
  await dialog().getByRole("combobox").selectOption("powder");
  await page.screenshot({ path: "evidence/delete-category-dialog.png" });
  await dialog().getByRole("button", { name: "Cancel", exact: true }).click();
  assert.deepEqual(await snapshot(), before);
  await menu("Blush", true);
  await page
    .getByRole("menuitem", { name: "Delete column", exact: true })
    .click();
  await unlockDeleteWord(page);
  await page.keyboard.press("Escape");
  await expect(dialog()).toHaveCount(0);
  assert.deepEqual(await snapshot(), before);
  report.checks.push(
    "Right-click and Shift+F10 expose Delete column; explicit destination is required and Cancel/Escape preserve the entire catalogue",
  );
  await assert.rejects(
    invoke("delete_section", {
      id: "blush",
      destination: "powder",
      expectedCount: 0,
    }),
  );
  assert.deepEqual(await snapshot(), before);
  report.checks.push(
    "Stale confirmation counts reject atomically without altering records",
  );
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await menu("Blush");
  await page
    .getByRole("menuitem", { name: "Delete column", exact: true })
    .click();
  await unlockDeleteWord(page);
  await dialog().getByRole("combobox").selectOption("powder");
  await dialog()
    .getByRole("button", { name: "Delete column", exact: true })
    .click();
  await expect(dialog()).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Section focus" }).getByRole("button"),
  ).toHaveCount(3);
  const two = await snapshot();
  assert.equal(two.sections.length, 2);
  assert.equal(two.portraits.length, 1000);
  assert.equal(two.settings.last_view_mode, "all");
  for (const old of before.portraits) {
    const current = two.portraits.find((p) => p.id === old.id);
    assert.ok(current);
    if (old.sectionId === "blush") {
      assert.equal(current.sectionId, "powder");
      const { sectionId: oldSection, sortOrder: oldOrder, ...original } = old;
      const { sectionId, sortOrder, ...preserved } = current;
      assert.deepEqual(preserved, original);
    } else assert.deepEqual(current, old);
  }
  assert.equal(
    await readFile(sentinel, "utf8"),
    "Never delete or move this file",
  );
  await layout(2);
  report.checks.push(
    "Deleting a focused populated category removes its tab/column, appends portraits with IDs and metadata intact, returns to All and fills width with two columns",
  );
  await page
    .getByRole("button", { name: "Catalogue settings", exact: true })
    .click();
  const settings = page.getByRole("dialog", { name: "Catalogue settings" });
  await settings.getByRole("textbox").first().fill("Kept Ω");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toHaveCount(0);
  await page.getByRole("button", { name: "Customise", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Column colours" }),
  ).toBeVisible();
  assert.equal((await snapshot()).sections.length, 2);
  await page.getByRole("button", { name: "Portraits", exact: true }).click();
  await menu("Cream");
  await page
    .getByRole("menuitem", { name: "Delete column", exact: true })
    .click();
  await unlockDeleteWord(page);
  await dialog().getByRole("combobox").selectOption("powder");
  await dialog()
    .getByRole("button", { name: "Delete column", exact: true })
    .click();
  await expect(dialog()).toHaveCount(0);
  await layout(1);
  await menu("Kept Ω");
  await expect(
    page.getByRole("menuitem", { name: "Delete column", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await assert.rejects(
    invoke("delete_section", {
      id: "powder",
      destination: null,
      expectedCount: 1000,
    }),
  );
  report.checks.push(
    "Settings/Customise work with fewer categories; one remaining column fills width and the last category is protected in UI and backend",
  );
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 240 },
  });
  await page.reload();
  await layout(1);
  const box = await page.locator(".catalogue").boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + 300, box.y + 220);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 140, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await page.getByRole("button", { name: "Reset view", exact: true }).click();
  assert.equal(
    await page
      .locator(".catalogue")
      .evaluate((el) => el.scrollTop - Number(el.dataset.panOriginY || 0)),
    0,
  );
  report.checks.push(
    "Whole-canvas zoom, Space panning and Reset view work with one category",
  );
  const final = await snapshot();
  await stop();
  await launch();
  assert.deepEqual((await snapshot()).portraits, final.portraits);
  assert.deepEqual((await snapshot()).sections, final.sections);
  assert.equal((await snapshot()).sections.length, 1);
  assert.equal(
    await readFile(sentinel, "utf8"),
    "Never delete or move this file",
  );
  report.checks.push(
    "Full restart keeps deleted categories removed and all 1,000 portraits/linked sentinel file preserved",
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/delete-category-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
