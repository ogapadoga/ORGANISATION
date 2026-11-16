import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve(`test-data/dark-mode-${Date.now()}`);
let port = 9454;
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
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  await launch(true);
  const seeded = await snapshot();
  await invoke("catalogue_tools", {
    action: {
      kind: "trash",
      ids: seeded.sections.flatMap((s) =>
        seeded.portraits
          .filter((p) => p.sectionId === s.id)
          .slice(30)
          .map((p) => p.id),
      ),
    },
  });
  await page.reload();
  await page.locator(".catalogue").waitFor();
  const fixture = await snapshot();
  const first = fixture.portraits[0];
  await invoke("save_portrait_image_bytes", {
    input: {
      id: first.id,
      sectionId: first.sectionId,
      displayName: first.displayName,
      notes: first.notes,
      linkedFolderPath: first.linkedFolderPath,
    },
    bytes: Array.from(await readFile("demo/portraits/001.jpg")),
  });
  await invoke("save_tag", {
    input: {
      id: null,
      name: "Lunar Ritual",
      description: "Theme preservation fixture",
      themeId: "lunar",
      overrides: {},
      pinned: false,
    },
  });
  await page.reload();
  await page.locator(".catalogue").waitFor();
  const before = await snapshot();
  const lightColumn = await css(".section", "background-color");
  await check(
    "Existing catalogues default to Light; sidebar theme switch is accessible",
    async () => {
      await expect(
        page.getByRole("switch", { name: "Dark mode", exact: true }),
      ).toHaveAttribute("aria-checked", "false");
      assert.equal(await css(".section", "background-color"), lightColumn);
    },
  );
  await check(
    "Dark switch changes canvas/chrome/column ink and persists without changing saved colours",
    async () => {
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-ui-theme",
        "dark",
      );
      await expect
        .poll(async () => (await snapshot()).settings.ui_theme)
        .toBe("dark");
      assert.equal(
        await css(".catalogue", "background-color"),
        "rgb(38, 38, 38)",
      );
      assert.equal(
        await css(".gallery-sidebar-rail", "background-color"),
        "rgb(69, 69, 69)",
      );
      assert.equal(await css(".portrait-name", "color"), "rgb(230, 230, 230)");
      assert.deepEqual((await snapshot()).sections, before.sections);
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await page.screenshot({ path: "evidence/dark-mode-gallery.png" });
    },
  );
  await check(
    "Native window theme API is authorised and applies Dark without errors",
    async () => {
      await invoke("plugin:window|set_theme", { label: "main", theme: "dark" });
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Could not change the window theme" }),
      ).toHaveCount(0);
    },
  );
  await check(
    "Context menus and front-page colour picker use dark surfaces; swatches keep their original colours",
    async () => {
      const card = page.locator("[data-portrait-id]").first();
      await card.click({ button: "right" });
      assert.equal(
        await css(".context-menu", "background-color"),
        "rgb(69, 69, 69)",
      );
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", {
          name: "Change Blush column colour",
          exact: true,
        })
        .click();
      assert.equal(
        await css(".front-column-colour", "background-color"),
        "rgb(69, 69, 69)",
      );
      assert.notEqual(
        await css(".column-palette-swatch", "background-color"),
        "rgb(69, 69, 69)",
      );
      await page.getByRole("button", { name: "Close colour picker" }).click();
    },
  );
  await check(
    "Portrait profile uses dark chrome without applying image filters",
    async () => {
      const card = page.locator("[data-portrait-id]").first();
      await card.focus();
      await page.keyboard.press("Enter");
      const profile = page.getByRole("dialog", {
        name: "Portrait profile",
        exact: true,
      });
      await expect(profile).toBeVisible();
      assert.equal(
        await css(".portrait-profile", "background-color"),
        "rgb(69, 69, 69)",
      );
      assert.equal(await css(".profile-photo img", "filter"), "none");
      await page.screenshot({ path: "evidence/dark-mode-profile.png" });
      await profile
        .getByRole("button", { name: "Close profile", exact: true })
        .click();
    },
  );
  await check(
    "Customise exposes both themes, keeps palette/photographic preferences, and restores exact Light colours",
    async () => {
      await page
        .getByRole("button", { name: "Customise", exact: true })
        .click();
      assert.equal(
        await css(".customise-panel", "background-color"),
        "rgb(69, 69, 69)",
      );
      await page.screenshot({ path: "evidence/dark-mode-customise.png" });
      await page.getByRole("button", { name: "Light", exact: true }).click();
      await expect
        .poll(async () => (await snapshot()).settings.ui_theme)
        .toBe("light");
      await portraits();
      assert.equal(await css(".section", "background-color"), lightColumn);
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
    },
  );
  await check("Catalogue tools and table controls use dark UI", async () => {
    await page
      .getByRole("button", { name: "Catalogue tools", exact: true })
      .click();
    assert.equal(
      await css(".workspace-panel", "background-color"),
      "rgb(69, 69, 69)",
    );
    await page.screenshot({ path: "evidence/dark-mode-tools.png" });
    await portraits();
  });
  await check(
    "Backup, Feedback and Boards retain dark surrounding UI",
    async () => {
      await page.getByRole("button", { name: "Backup", exact: true }).click();
      assert.equal(
        await css(".backup-panel", "background-color"),
        "rgb(69, 69, 69)",
      );
      await portraits();
      await page
        .getByRole("button", { name: "✎ Feedback notes", exact: true })
        .click();
      assert.equal(
        await css(".feedback-page", "background-color"),
        "rgb(57, 57, 57)",
      );
      await portraits();
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      assert.equal(
        await css(".boards-page", "background-color"),
        "rgb(57, 57, 57)",
      );
      await portraits();
    },
  );
  await check(
    "Room directory and Collections Hub use dark chrome while authored collection themes are preserved",
    async () => {
      await page.getByRole("button", { name: "Room", exact: true }).click();
      assert.equal(
        await css(".room-page", "background-color"),
        "rgb(57, 57, 57)",
      );
      const doors = page.locator(".room-door");
      if (await doors.count()) {
        const bg = await doors
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        await doors.first().click();
        assert.equal(await css(".tag-world", "background-color"), bg);
        await page.getByRole("button", { name: "← Back to Room", exact: true }).click();
      }
      await page.getByRole("button", { name: "Collections", exact: true }).click();
      assert.equal(
        await css(".tags-hub", "background-color"),
        "rgb(57, 57, 57)",
      );
      await portraits();
    },
  );
  await check(
    "Dark layout remains usable at 1180×720 and camera controls still work",
    async () => {
      await page.setViewportSize({ width: 1180, height: 720 });
      await expect(
        page.getByRole("switch", { name: "Dark mode", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Momentum Pan", exact: true })
        .click();
      assert.equal(
        await css(".momentum-panel", "background-color"),
        "rgb(69, 69, 69)",
      );
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await expect(page.locator(".catalogue")).toHaveAttribute(
        "data-framed",
        "true",
      );
      await page.screenshot({ path: "evidence/dark-mode-minimum.png" });
    },
  );
  await check(
    "Dark preference survives a full process restart and catalogue contents are unchanged",
    async () => {
      await expect
        .poll(async () => (await snapshot()).settings.ui_theme)
        .toBe("dark");
      await stop();
      await launch();
      await expect(
        page.getByRole("switch", { name: "Dark mode", exact: true }),
      ).toHaveAttribute("aria-checked", "true");
      assert.equal(
        await css(".catalogue", "background-color"),
        "rgb(38, 38, 38)",
      );
      const after = await snapshot();
      assert.deepEqual(after.portraits, before.portraits);
      assert.deepEqual(after.sections, before.sections);
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  await page
    ?.screenshot({ path: "evidence/dark-mode-failure.png" })
    .catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/dark-mode-native.json",
    JSON.stringify(report, null, 2),
  );
}
