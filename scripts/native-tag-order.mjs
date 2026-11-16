import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/tag-order-${Date.now()}`);
await mkdir(root, { recursive: true });
let child, browser, page;
const report = { status: "PENDING", checks: [], errors: [] };
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function launch(seed = false) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9369",
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9369/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9369");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page.locator(".catalogue, .tags-hub").first().waitFor();
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = undefined;
  if (child && child.exitCode === null && !child.killed) {
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await ended;
  }
  child = undefined;
  for (let i = 0; i < 100; i++) {
    try {
      await fetch("http://127.0.0.1:9369/json/version");
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Test app debug endpoint did not close");
}
const cards = () => page.locator(".tag-hub-card");
const ids = () =>
  cards().evaluateAll((els) => els.map((el) => el.dataset.tagId));
async function openHub() {
  if (!(await page.locator(".tags-hub").isVisible()))
    await page.getByRole("button", { name: "Collections", exact: true }).click();
  await expect(cards()).toHaveCount(8);
}
async function checkOrder(expected) {
  await expect.poll(ids).toEqual(expected);
  await expect
    .poll(async () => (await invoke("load_tags")).tags.map((t) => t.id))
    .toEqual(expected);
}
async function move(source, target, after = false) {
  const sourceEl = page.locator(`[data-tag-id="${source}"] .tag-preview`);
  const targetEl = page.locator(`[data-tag-id="${target}"]`);
  await targetEl.scrollIntoViewIfNeeded();
  const box = await targetEl.boundingBox();
  await sourceEl.dragTo(targetEl, {
    targetPosition: { x: after ? box.width - 8 : 8, y: 50 },
  });
}
try {
  await launch(true);
  const original = await invoke("load_catalogue");
  for (let i = 0; i < 8; i++) {
    await invoke("save_tag", {
      input: {
        id: null,
        name: `Collection ${i + 1}`,
        description: "Drag this collection",
        themeId: "lunar",
        overrides: {},
        pinned: i === 0,
      },
    });
  }
  const tagsBefore = await invoke("load_tags");
  await page.reload();
  await openHub();
  await page
    .getByRole("combobox", { name: "Sort", exact: true })
    .selectOption("name");
  let expected = await ids();
  const last = expected.pop();
  await move(last, expected[0]);
  expected.unshift(last);
  await checkOrder(expected);
  await expect(
    page.getByRole("combobox", { name: "Sort", exact: true }),
  ).toHaveValue("manual");
  await expect(page.locator(".tag-world")).toHaveCount(0);
  report.checks.push(
    "Drag whole preview across rows; switches sorted view to manual without opening collection",
  );
  const first = expected.shift();
  await move(first, expected.at(-1), true);
  expected.push(first);
  await checkOrder(expected);
  report.checks.push(
    "Drop after the final box; pinned boxes follow exact manual placement",
  );
  await move(expected[0], expected[0]);
  await checkOrder(expected);
  const external = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.setData("application/x-organisation-tag", "unknown-id");
    return dt;
  });
  await cards().first().dispatchEvent("drop", { dataTransfer: external });
  await checkOrder(expected);
  report.checks.push(
    "Self-drop and external unknown drag cannot corrupt order",
  );
  await page
    .getByRole("textbox", { name: "Search all collections" })
    .fill("Collection 1");
  await expect(cards()).toHaveCount(1);
  await expect(cards().first()).toHaveAttribute("draggable", "false");
  await page.getByRole("textbox", { name: "Search all collections" }).fill("");
  await page.getByRole("checkbox", { name: "Pinned only" }).check();
  await expect(cards().first()).toHaveAttribute("draggable", "false");
  await page.getByRole("checkbox", { name: "Pinned only" }).uncheck();
  await checkOrder(expected);
  report.checks.push(
    "Filtered views explain and prevent partial-list reordering",
  );
  await cards()
    .first()
    .getByRole("button", { name: /^More options for/ })
    .click();
  await cards()
    .first()
    .getByRole("button", { name: "Move later", exact: true })
    .click();
  [expected[0], expected[1]] = [expected[1], expected[0]];
  await checkOrder(expected);
  await page
    .locator(`[data-tag-id="${expected[1]}"]`)
    .getByRole("button", { name: "Move earlier", exact: true })
    .click();
  [expected[0], expected[1]] = [expected[1], expected[0]];
  await checkOrder(expected);
  report.checks.push(
    "Move earlier and Move later provide accessible alternatives",
  );
  await page.screenshot({ path: resolve("evidence/tag-order-native.png") });
  await stop();
  await launch();
  await openHub();
  await checkOrder(expected);
  await expect(
    page.getByRole("combobox", { name: "Sort", exact: true }),
  ).toHaveValue("manual");
  const after = await invoke("load_catalogue");
  assert.deepEqual(after.portraits, original.portraits);
  assert.deepEqual(after.sections, original.sections);
  const tagsAfter = await invoke("load_tags");
  const stable = (tags) =>
    tags
      .map(({ sortOrder, ...tag }) => tag)
      .sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(stable(tagsAfter.tags), stable(tagsBefore.tags));
  assert.deepEqual(tagsAfter.memberships, tagsBefore.memberships);
  report.checks.push(
    "Full application restart retains order and sort; portrait/tag content and memberships unchanged",
  );
  await cards()
    .first()
    .getByRole("button", { name: "Open tag ↗", exact: true })
    .click();
  await expect(page.locator(".tag-world")).toBeVisible();
  report.checks.push("Ordinary collection opening remains functional");
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.error = String(e.stack ?? e);
  process.exitCode = 1;
} finally {
  await writeFile(
    resolve("evidence/tag-order-native.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  await stop();
}
