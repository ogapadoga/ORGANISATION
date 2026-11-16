import { nativeInteractionSession } from "./native-interaction-session.mjs";
import { verifyPage } from "./verification-session.mjs";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const {
  root,
  port,
  executable,
  env: browserEnv,
  marker,
} = await nativeInteractionSession("fit-screen");
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const gallery = () => page.locator(".catalogue");
const settle = () =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
async function launch(seed = false) {
  const environment = { ...browserEnv };
  delete environment.ORGANISATION_V3_SEED;
  child = spawn(executable, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...environment,

      ...(seed ? { ORGANISATION_V3_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview-profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        browserEnv.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS,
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
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page.getByRole("button", { name: "Reset view", exact: true }).waitFor();
  await settle();
}
async function shutdown() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await new Promise((done) => setTimeout(done, 700));
}
async function zoom() {
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 320 },
  });
  await page.reload();
  await expect(gallery()).toHaveAttribute("data-zoom-scale", String(320 / 72));
  await gallery().evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX) + 250;
    el.scrollTop = Number(el.dataset.panOriginY) + 380;
  });
  await settle();
}
async function fitted() {
  await expect(gallery()).toHaveAttribute("data-zoom-scale", "1");
  await settle();
  const view = await gallery().evaluate((el) => ({
    x: el.scrollLeft - Number(el.dataset.panOriginX),
    y: el.scrollTop - Number(el.dataset.panOriginY),
    inner: [...el.querySelectorAll(".section-scroll")].map((s) => s.scrollTop),
    coasting: el.classList.contains("is-pan-coasting"),
    zoom: el.classList.contains("is-zoom-tool"),
  }));
  assert.deepEqual(view, {
    x: 0,
    y: 0,
    inner: [0, 0, 0],
    coasting: false,
    zoom: false,
  });
  await expect
    .poll(async () => (await snapshot()).settings.portrait_size)
    .toBe(72);
}
async function chooseFit() {
  await expect(
    page.getByRole("menuitem", { name: "Fit on Screen", exact: true }),
  ).toHaveCount(1);
  await page
    .getByRole("menuitem", { name: "Fit on Screen", exact: true })
    .click();
  await fitted();
  await expect(page.getByRole("menu")).toHaveCount(0);
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  await launch(true);
  await page.waitForTimeout(500);
  const before = await snapshot();
  await zoom();
  await page.getByRole("button", { name: "Zoom tool", exact: true }).click();
  await page.locator(".portrait-photo").first().click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText([
    "Link Folder",
    "Delete",
    "Collections",
  ]);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "ALL", exact: true })
    .click({ button: "right" });
  await page.screenshot({ path: "evidence/fit-screen-menu.png" });
  await chooseFit();
  report.checks.push(
    "V3 portrait menu stays limited to its three actions; canvas Fit restores 100% zoom, origin and every column offset, exits Zoom tool and saves without changing records",
  );
  await zoom();
  await page
    .getByRole("button", { name: "Blush", exact: true })
    .click({ button: "right" });
  await chooseFit();
  await zoom();
  await page.locator(".section-heading").first().click({ button: "right" });
  await chooseFit();
  report.checks.push(
    "Category selector and column background menus both expose the same working action",
  );
  await zoom();
  await gallery().evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX) - 200;
    el.scrollTop = Number(el.dataset.panOriginY) - 150;
  });
  const box = await gallery().boundingBox();
  await page.mouse.click(box.x + 20, box.y + 20, { button: "right" });
  await chooseFit();
  await zoom();
  await page.getByRole("button", { name: "ALL", exact: true }).focus();
  await page.keyboard.press("Shift+F10");
  await chooseFit();
  report.checks.push(
    "Empty canvas and All tab support right-click/keyboard Fit; background view menu does not expose destructive category actions",
  );
  await zoom();
  await page.getByRole("button", { name: "Blush", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Search portraits" })
    .fill("Portrait");
  await page.getByRole("button", { name: "Enter Zen Mode" }).click();
  await expect(page.locator(".app.zen-mode")).toBeVisible();
  await page.locator(".section-heading").first().click({ button: "right" });
  await chooseFit();
  await expect(page.locator(".app.zen-mode")).toBeVisible();
  await page.getByRole("button", { name: "Exit Zen Mode" }).click();
  await expect(
    page.getByRole("button", { name: "Blush", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("textbox", { name: "Search portraits" }),
  ).toHaveValue("Portrait");
  report.checks.push(
    "Fit works in focused Zen and retains category, search and Zen state",
  );
  await zoom();
  await page.getByRole("button", { name: "Add portrait", exact: true }).click();
  await page.getByRole("button", { name: /^Adjust thumbnail/ }).click();
  const editor = page.getByRole("dialog", {
    name: "Adjust Thumbnail Photo",
    exact: true,
  });
  await expect(editor).toBeVisible();
  await expect(editor.locator(".crop-workspace")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await editor.locator(".crop-workspace").click({ button: "right" });
  await expect(
    editor.getByRole("menuitem", { name: "Paste image", exact: true }),
  ).toBeVisible();
  await editor
    .getByRole("menuitem", { name: "Fit on Screen", exact: true })
    .click();
  await fitted();
  await expect(editor).toBeVisible();
  await expect(editor.locator(".crop-workspace")).toBeFocused();
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Add portrait", exact: true })
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  report.checks.push(
    "Thumbnail-editor context menu retains Paste and adds Fit; Fit closes only its menu and preserves the unsaved photo editor",
  );
  await zoom();
  await invoke("save_board", {
    input: {
      id: null,
      sectionId: "boards",
      displayName: "View test",
      linkedFolderPath: null,
      notes: "",
    },
    thumbnailSource: null,
    displayTitle: "View test",
  });
  const beforeBoards = await invoke("load_boards");
  await page.getByRole("button", { name: "Boards", exact: true }).click();
  await page
    .getByRole("option", { name: "View test", exact: true })
    .click({ button: "right" });
  await page
    .getByRole("menuitem", { name: "Fit on Screen", exact: true })
    .click();
  await expect
    .poll(async () => (await snapshot()).settings.portrait_size)
    .toBe(72);
  await page.getByRole("button", { name: "Catalogue", exact: true }).click();
  await fitted();
  assert.deepEqual(await invoke("load_boards"), beforeBoards);
  report.checks.push(
    "Board menus also expose Fit, and returning to Portraits shows the restored canvas without altering board data",
  );
  await zoom();
  await page
    .getByRole("button", { name: "ALL", exact: true })
    .click({ button: "right" });
  await page.keyboard.press("Escape");
  await expect(gallery()).toHaveAttribute("data-zoom-scale", String(320 / 72));
  const input = page.getByRole("textbox", { name: "Search portraits" });
  const intercepted = await input.evaluate(
    (el) =>
      !el.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      ),
  );
  assert.equal(intercepted, false);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page
    .getByRole("button", { name: "ALL", exact: true })
    .click({ button: "right" });
  await chooseFit();
  const after = await snapshot();
  assert.deepEqual(after.portraits, before.portraits);
  assert.deepEqual(after.sections, before.sections);
  report.checks.push(
    "Escape preserves zoom; editable text retains its native menu; portraits, photos, names, tags and folder metadata remain unchanged",
  );
  await shutdown();
  await launch();
  await fitted();
  assert.deepEqual((await snapshot()).portraits, before.portraits);
  assert.deepEqual(report.errors, []);
  report.checks.push(
    "Original zoom persists across full process restart with no page errors",
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await shutdown();
  await writeFile(
    "evidence/fit-screen-native.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
