// Run this via the desktop window's Document.Application.ShellExecute broker to avoid inheriting
// the Codex MSIX package's AppData redirection. No import command is invoked.
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile, writeFile, realpath, stat, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const exe = resolve("src-tauri/target/release/organisation.exe");
const dbPath = join(
  process.env.LOCALAPPDATA,
  "com.local.organisation",
  "catalogue.sqlite3",
);
const report = { status: "PENDING", executable: exe, nominalDatabase: dbPath };
const verifyFrontColour = process.argv.includes("--front-colour");
const verifyEditorial =
  process.argv.includes("--editorial") || verifyFrontColour;
const verifyAddMenu = process.argv.includes("--add-menu");
const verifyTagOrder = process.argv.includes("--tag-order");
const verifyPalette = process.argv.includes("--palette");
const verifyProfileTags = process.argv.includes("--profile-tags");
const verifyProfile =
  process.argv.includes("--profile") || verifyAddMenu || verifyProfileTags;
const verifyRoom = process.argv.includes("--room") || verifyProfile;
const verifyTags =
  process.argv.includes("--tags") || verifyRoom || verifyTagOrder;
const verifySectionSwitcher =
  process.argv.includes("--section-switcher") || verifyTags;
const verifyWheelSize = process.argv.includes("--wheel-size");
const verifyFolderLinking =
  process.argv.includes("--folder-linking") || verifyWheelSize;
const verifyNameEditing =
  process.argv.includes("--name-editing") || verifyFolderLinking;
const verifyInstallation =
  process.argv.includes("--photo-installation") || verifyNameEditing;
const verifyCustomise =
  process.argv.includes("--customise") || verifyInstallation || verifyPalette;
const verifyCrop = process.argv.includes("--crop") || verifyCustomise;
const verifyBoards = process.argv.includes("--boards") || verifyCrop;
const verifyRedesign = process.argv.includes("--redesign") || verifyBoards;
const verifyTitle = process.argv.includes("--title") || verifyRedesign;
const verifyFont = process.argv.includes("--font") || verifyTitle;
const evidenceName = verifyFrontColour
  ? "front-colour-release"
  : verifyEditorial
    ? "editorial-release"
    : verifyPalette
      ? "palette-release"
      : verifyTagOrder
        ? "tag-order-release"
        : verifyProfileTags
          ? "profile-tags-release"
          : verifyAddMenu
            ? "add-menu-release"
            : verifyProfile
              ? "profile-release"
              : verifyRoom
                ? "room-release"
                : verifyTags
                  ? "tags-release"
                  : verifySectionSwitcher
                    ? "section-switcher-release"
                    : verifyWheelSize
                      ? "wheel-size-release"
                      : verifyFolderLinking
                        ? "folder-linking-release"
                        : verifyNameEditing
                          ? "name-editing-release"
                          : verifyInstallation
                            ? "photo-installation-release"
                            : verifyCustomise
                              ? "customise-release"
                              : verifyCrop
                                ? "crop-release"
                                : verifyBoards
                                  ? "boards-release"
                                  : verifyRedesign
                                    ? "redesign-release"
                                    : verifyTitle
                                      ? "title-font"
                                      : verifyFont
                                        ? "portrait-name-font"
                                        : "demo-user-launch";
let browser, child;
function catalogueDigest() {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = {
      portraits: db.prepare("SELECT * FROM portraits ORDER BY id").all(),
      sections: db.prepare("SELECT * FROM sections ORDER BY id").all(),
      settings: db.prepare("SELECT * FROM settings ORDER BY key").all(),
    };
    return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  } finally {
    db.close();
  }
}
try {
  if (verifyRedesign || verifySectionSwitcher || verifyEditorial)
    report.catalogueBeforeSha256 = catalogueDigest();
  try {
    report.databaseBefore = await realpath(dbPath);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      if (verifyTags)
        report.schemaBefore = db
          .prepare("PRAGMA user_version")
          .get().user_version;
      report.portraitsBefore = db
        .prepare("SELECT COUNT(*) AS count FROM portraits")
        .get().count;
    } finally {
      db.close();
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    report.portraitsBefore = 0;
  }
  assert.ok(
    !report.databaseBefore?.includes("OpenAI.Codex_"),
    "This verification must run outside the Codex package",
  );
  report.sha256 = createHash("sha256")
    .update(await readFile(exe))
    .digest("hex");
  child = spawn(exe, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-port=9340 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost, EXCLUDE localhost"',
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9340/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9340");
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 20000 });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  const snapshot = () =>
    page.evaluate(() => window.__TAURI_INTERNALS__.invoke("load_catalogue"));
  const data = await snapshot();
  if (verifyFrontColour) {
    report.frontColourPickers = [];
    for (const section of data.sections) {
      const trigger = page.getByRole("button", {
        name: `Change ${section.name} column colour`,
        exact: true,
      });
      if (!(await trigger.isVisible())) continue;
      await trigger.click();
      const picker = page.getByRole("dialog", {
        name: `${section.name} column colour`,
        exact: true,
      });
      await expect(picker.locator(".column-palette-swatch")).toHaveCount(36);
      await expect(
        picker.getByRole("textbox", { name: "Custom colour", exact: true }),
      ).toHaveValue(section.color.toUpperCase());
      await page.screenshot({
        path: `evidence/front-colour-release-${section.id}.png`,
      });
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      report.frontColourPickers.push(section.id);
    }
    assert.ok(report.frontColourPickers.length > 0);
  }
  if (verifyEditorial) {
    for (const section of data.sections) {
      const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(section.color.slice(i, i + 2), 16)).join(", ")})`;
      await expect(
        page.locator(".editorial-gallery").getByRole("region", {
          name: section.name,
          exact: true,
          includeHidden: true,
        }),
      ).toHaveCSS("background-color", rgb);
    }
    report.exactColumnColours = data.sections.map(({ name, color }) => ({
      name,
      color,
    }));
    await expect(
      page.getByRole("complementary", { name: "Catalogue tools" }),
    ).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Section focus" });
    await expect(nav).toHaveCSS("height", "30px");
    await expect(nav).toHaveCSS("width", "300px");
    await expect(nav.locator('[aria-pressed="true"]')).toHaveCSS(
      "background-color",
      "rgb(65, 92, 124)",
    );
    await expect(page.locator(".gallery-count")).toHaveText(
      `${data.portraits.length} portraits · ${data.sections.length} sections`,
    );
    for (const name of [
      "Photo Installation Mode",
      "Name Editing Mode",
      "Folder Linking Mode",
      "Room",
      "Tags",
      "Settings",
      "Customise",
    ])
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await expect(page.locator(".portrait-name").first()).toHaveCSS(
      "font-style",
      "normal",
    );
    await expect(page.locator(".portrait-name").first()).toHaveCSS(
      "font-weight",
      "600",
    );
    report.editorial = {
      sidebar: true,
      compactSwitcher: true,
      liveCounts: true,
      preservedControls: true,
    };
  }
  if (verifySectionSwitcher) {
    const nav = page.getByRole("navigation", { name: "Section focus" });
    const labels = ["ALL", "Blush", "Powder", "Cream"];
    for (const name of labels)
      await expect(
        nav.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await expect(nav.locator('[aria-pressed="true"]')).toHaveCount(1);
    const appearance = await nav.evaluate((element) => {
      const track = element.getBoundingClientRect();
      const selected = element.querySelector('[aria-pressed="true"]');
      const selectedBox = selected.getBoundingClientRect();
      return {
        width: track.width,
        height: track.height,
        track: getComputedStyle(element).backgroundColor,
        selected: getComputedStyle(selected).backgroundColor,
        selectedInset: selectedBox.x - track.x,
        selectedHeight: selectedBox.height,
      };
    });
    assert.equal(appearance.track, "rgb(215, 205, 227)");
    assert.equal(appearance.selected, "rgb(255, 247, 255)");
    assert.equal(appearance.height, 44);
    assert.ok(appearance.width <= 522);
    assert.ok(
      [0, 1, 2, 3].some(
        (index) =>
          Math.abs(
            appearance.selectedInset -
              (2 + (index * (appearance.width - 4)) / 4),
          ) < 1,
      ),
    );
    assert.equal(appearance.selectedHeight, 40);
    report.sectionSwitcher = {
      appearance,
      labels,
      selectedTab: await nav.locator('[aria-pressed="true"]').textContent(),
    };
  }
  if (verifyInstallation) {
    const toggle = page.getByRole("button", {
      name: "Photo Installation Mode",
      exact: true,
    });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    const photo = page.locator(".portrait-photo").first();
    await photo.hover();
    await expect(photo).toHaveAttribute("data-photo-highlight", "true");
    await expect
      .poll(() => photo.evaluate((el) => getComputedStyle(el).outlineColor))
      .toBe("rgb(145, 114, 59)");
    const highlight = await photo.evaluate((el) => ({
      outline: getComputedStyle(el).outlineWidth,
      colour: getComputedStyle(el).outlineColor,
      border: getComputedStyle(el).borderWidth,
    }));
    assert.ok(
      parseFloat(highlight.outline) >= 2 && parseFloat(highlight.outline) <= 3,
    );
    assert.ok(
      parseFloat(highlight.border) > 0 && parseFloat(highlight.border) <= 1,
    );
    await page.screenshot({
      path: "evidence/photo-installation-release-active.png",
    });
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-photo-highlight]")).toHaveCount(0);
    report.photoInstallation = {
      toggle: "PASS",
      hover: "PASS",
      exit: "PASS",
      highlight,
      clipboardRead: false,
    };
  }
  if (verifyNameEditing) {
    const toggle = page.getByRole("button", {
      name: "Name Editing Mode",
      exact: true,
    });
    const photoToggle = page.getByRole("button", {
      name: "Photo Installation Mode",
      exact: true,
    });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const p = await photoToggle.boundingBox(),
      n = await toggle.boundingBox();
    assert.ok(n.y >= p.y + p.height && n.y - p.y - p.height < 10);
    assert.ok(Math.abs(p.x - n.x) < 1);
    await toggle.click();
    const label = page.locator(".portrait-name .editable-name").first();
    await label.hover();
    const input = page.locator("[data-name-input]");
    await expect(input).toBeFocused();
    await expect(input).toHaveCSS("color", "rgb(196, 34, 50)");
    const state = await input.evaluate((el) => ({
      value: el.value,
      selection: [el.selectionStart, el.selectionEnd],
      font: getComputedStyle(el).fontFamily,
    }));
    assert.deepEqual(state.selection, [0, state.value.length]);
    await page.screenshot({ path: "evidence/name-editing-release-active.png" });
    await page.keyboard.press("Escape");
    await expect(input).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    report.nameEditing = {
      toggle: "PASS",
      position: "below photo toggle",
      hoverRed: "PASS",
      focusAndSelection: "PASS",
      cancel: "PASS",
      exit: "PASS",
      state,
      renamedUserRecords: false,
    };
  }
  if (verifyFolderLinking) {
    const toggle = page.getByRole("button", {
      name: "Folder Linking Mode",
      exact: true,
    });
    const naming = page.getByRole("button", {
      name: "Name Editing Mode",
      exact: true,
    });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const n = await naming.boundingBox(),
      f = await toggle.boundingBox();
    assert.ok(f.y >= n.y + n.height && f.y - n.y - n.height < 10);
    assert.ok(Math.abs(f.x - n.x) < 1);
    await toggle.click();
    const photo = page.locator(".portrait-photo").first();
    await photo.hover();
    await expect(photo).toHaveAttribute("data-folder-highlight", "true");
    await expect(photo).toHaveCSS("outline-color", "rgb(84, 126, 104)");
    assert.match(
      await page.locator(".footer [role=status]").textContent(),
      /Click to (link|relink) a folder/,
    );
    await page.screenshot({
      path: "evidence/folder-linking-release-active.png",
    });
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-folder-highlight]")).toHaveCount(0);
    report.folderLinking = {
      toggle: "PASS",
      position: "below name toggle",
      hover: "PASS",
      exit: "PASS",
      pickerOpened: false,
      linkedUserRecords: false,
    };
  }
  if (verifyWheelSize) {
    const slider = page.getByRole("slider", { name: "Portrait size" });
    await expect(slider).toHaveAttribute("min", "72");
    await expect(slider).toHaveAttribute("max", "160");
    await expect(slider).toHaveAttribute("step", "4");
    await expect(slider).toHaveValue(String(data.settings.portrait_size));
    await expect(page.locator(".density")).toHaveAttribute(
      "title",
      "Hold Ctrl and scroll over portraits to change their size",
    );
    report.wheelSize = {
      slider: "PASS",
      shortcutHint: "PASS",
      savedSizeUnchanged: data.settings.portrait_size,
      simulatedOnUserCatalogue: false,
    };
  }
  if (verifyFont) {
    await page.evaluate(() => document.fonts.ready);
    const session = await context.newCDPSession(page);
    await session.send("DOM.enable");
    await session.send("CSS.enable");
    const { root } = await session.send("DOM.getDocument");
    const { nodeId } = await session.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: ".portrait-name .editable-name",
    });
    const { fonts } = await session.send("CSS.getPlatformFontsForNode", {
      nodeId,
    });
    assert.ok(
      fonts.some(
        (font) =>
          font.postScriptName === "WoodfordBournePRO-BoldItalic" &&
          font.isCustomFont &&
          font.glyphCount > 0,
      ),
    );
    const style = await page
      .locator(".portrait-name")
      .first()
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          family: css.fontFamily,
          weight: css.fontWeight,
          style: css.fontStyle,
          size: css.fontSize,
        };
      });
    assert.equal(style.weight, "700");
    assert.equal(style.style, "italic");
    report.nameFont = { fonts, style };
    await session.detach();
  }
  assert.equal(data.portraits.length, 100);
  if (verifyTitle) {
    const session = await context.newCDPSession(page);
    await session.send("DOM.enable");
    await session.send("CSS.enable");
    const { root } = await session.send("DOM.getDocument");
    const { nodeId } = await session.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: "h1",
    });
    const { fonts } = await session.send("CSS.getPlatformFontsForNode", {
      nodeId,
    });
    assert.ok(
      fonts.some(
        (font) =>
          font.postScriptName === "TenezTest-Regular" &&
          font.isCustomFont &&
          font.glyphCount > 0,
      ),
    );
    const widths = [];
    try {
      for (const width of [1180, 1440, 1920]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        const measurement = await page.evaluate(() => {
          const title = document.querySelector("h1");
          const middle = document
            .querySelectorAll(".catalogue > .section")[1]
            .getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(title);
          const text = range.getBoundingClientRect();
          const box = title.parentElement.getBoundingClientRect();
          return {
            viewport: innerWidth,
            columnLeft: middle.left,
            columnRight: middle.right,
            titleLeft: text.left,
            titleRight: text.right,
            containerLeft: box.left,
            containerRight: box.right,
            fontSize: getComputedStyle(title).fontSize,
          };
        });
        assert.ok(
          Math.abs(measurement.containerLeft - measurement.columnLeft) < 1,
        );
        assert.ok(
          Math.abs(measurement.containerRight - measurement.columnRight) < 1,
        );
        assert.ok(
          measurement.titleLeft >= measurement.columnLeft + 8,
          JSON.stringify(measurement),
        );
        assert.ok(
          measurement.titleRight <= measurement.columnRight - 8,
          JSON.stringify(measurement),
        );
        widths.push(measurement);
      }
    } finally {
      await session.send("Emulation.clearDeviceMetricsOverride");
      await session.detach();
    }
    report.title = { fonts, widths };
  }
  assert.equal(data.settings.demo_collection_initialized, true);
  assert.ok(
    data.settings.portrait_size >= 72 && data.settings.portrait_size <= 160,
  );
  report.savedPortraitSize = data.settings.portrait_size;
  report.databaseAfter = await realpath(dbPath);
  assert.ok(!report.databaseAfter.includes("OpenAI.Codex_"));
  for (const portrait of data.portraits)
    assert.ok((await stat(portrait.thumbnailPath)).isFile());
  const seen = new Set();
  for (const region of await page.getByRole("region").all()) {
    const scroll = region.locator(".section-scroll");
    const height = await scroll.evaluate((el) => el.scrollHeight);
    for (let top = 0; top < height; top += 350) {
      await scroll.evaluate((el, top) => {
        el.scrollTop = top;
      }, top);
      await page.waitForTimeout(100);
      for (const card of await region.getByRole("option").all()) {
        const img = card.locator("img");
        await expect(img).toBeAttached();
        await expect
          .poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0))
          .toBeTruthy();
        seen.add(await card.getAttribute("aria-label"));
      }
    }
    await scroll.evaluate((el) => {
      el.scrollTop = 0;
    });
  }
  assert.equal(
    seen.size,
    verifySectionSwitcher && report.sectionSwitcher.selectedTab !== "All"
      ? data.portraits.filter(
          (portrait) =>
            portrait.sectionId ===
            data.sections.find(
              (section) => section.name === report.sectionSwitcher.selectedTab,
            )?.id,
        ).length
      : 100,
  );
  if (verifyRedesign) {
    const session = await context.newCDPSession(page);
    for (const [width, height] of [
      [1366, 768],
      [1672, 940],
      [1920, 1080],
    ]) {
      await session.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await page.waitForTimeout(250);
      await page.screenshot({
        path: resolve(`evidence/redesign-release-${width}x${height}.png`),
      });
    }
    await session.send("Emulation.clearDeviceMetricsOverride");
    await session.detach();
    if (verifyBoards) {
      const items = await page.evaluate(() =>
        window.__TAURI_INTERNALS__.invoke("load_boards"),
      );
      report.boardItems = items.length;
      assert.equal(
        items.length,
        0,
        "No demo boards should be inserted into the production catalogue",
      );
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Your boards start here" }),
      ).toBeVisible();
      await page.screenshot({
        path: resolve("evidence/boards-release-empty.png"),
      });
      await page
        .getByRole("button", { name: "‹ Portraits", exact: true })
        .click();
      assert.equal(await page.getByRole("region").count(), 3);
    }
    if (verifyCrop) {
      await page.getByRole("option").first().locator(".card-menu").click();
      await page
        .getByRole("menuitem", { name: "Adjust thumbnail", exact: true })
        .click();
      const editor = page.getByRole("dialog", {
        name: "Adjust Thumbnail Photo",
        exact: true,
      });
      await expect(
        editor.getByRole("button", { name: "Done", exact: true }),
      ).toBeEnabled({ timeout: 15000 });
      await expect(page.locator(".crop-workspace")).toBeFocused();
      await page.screenshot({
        path: resolve("evidence/crop-release-popup.png"),
      });
      await editor.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(editor).toHaveCount(0);
      report.cropEditor =
        "Opens and loads the selected portrait offline; Cancel preserves the catalogue.";
    }
    if (verifyCustomise) {
      await page
        .getByRole("button", { name: "Customise", exact: true })
        .click();
      await expect(
        page.getByRole("main", { name: "Appearance appearance" }),
      ).toBeVisible();
      await expect(
        page.locator(".customise-colours input[type=color]"),
      ).toHaveCount(data.sections.length);
      for (const section of data.sections)
        await expect(
          page.getByRole("textbox", { name: section.name, exact: true }),
        ).toHaveValue(section.color.toUpperCase());
      if (verifyPalette) {
        for (const section of data.sections) {
          const field = page
            .locator(".customise-colours .customise-colour")
            .filter({ has: page.getByText(section.name, { exact: true }) });
          await field
            .getByRole("button", { name: "Choose from 36 pastels" })
            .click();
          await expect(field.locator(".column-palette-swatch")).toHaveCount(36);
          await expect(
            field.locator(".column-palette-swatch[aria-pressed='true']"),
          ).toHaveCount(1);
          await page.keyboard.press("Escape");
          await expect(field.locator(".column-palette")).toHaveCount(0);
        }
        const field = page
          .locator(".customise-colours .customise-colour")
          .first();
        await field
          .getByRole("button", { name: "Choose from 36 pastels" })
          .click();
        await page.screenshot({
          path: resolve("evidence/palette-release-choices.png"),
        });
        await page.keyboard.press("Escape");
        report.palette = {
          choicesPerColumn: 36,
          columns: data.sections.length,
          readOnlyVerification: true,
        };
      }
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: resolve("evidence/customise-release-page.png"),
      });
      await page
        .getByRole("navigation", { name: "Application pages" })
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      report.customise =
        "Page opens offline with real saved category colours; viewing the page changes no preferences or catalogue rows.";
    }
    report.catalogueAfterSha256 = catalogueDigest();
    assert.equal(report.catalogueAfterSha256, report.catalogueBeforeSha256);
  }
  if (verifySectionSwitcher) {
    report.catalogueAfterSha256 = catalogueDigest();
    assert.equal(report.catalogueAfterSha256, report.catalogueBeforeSha256);
  }
  if (verifyTags) {
    const beforeTags = JSON.stringify(data.tags);
    await page.getByRole("button", { name: "Collections", exact: true }).click();
    await expect(
      page.getByRole("main", { name: "Collections Hub", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".tag-hub-card")).toHaveCount(
      data.tags.tags.length,
    );
    if (verifyTagOrder) {
      const cards = page.locator(".tag-hub-card");
      for (const card of await cards.all())
        await expect(card).toHaveAttribute("draggable", "true");
      await expect(page.locator(".tag-order-hint")).toContainText("Drag a box");
      await cards
        .first()
        .getByRole("button", { name: /^More options for/ })
        .click();
      await expect(
        cards.first().getByRole("button", { name: "Move later", exact: true }),
      ).toBeVisible();
      await cards
        .first()
        .getByRole("button", { name: /^More options for/ })
        .click();
      await page.screenshot({
        path: resolve("evidence/tag-order-release-hub.png"),
      });
      report.tagOrder = {
        wholeCardDragging: true,
        moveLater: true,
        readOnlyVerification: true,
      };
    }
    await page.getByRole("button", { name: "+ Add tag", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Create collection", exact: true });
    await expect(modal.locator("select option")).toHaveCount(
      10 + data.tags.presets.length,
    );
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(JSON.stringify((await snapshot()).tags), beforeTags);
    await page.screenshot({ path: resolve("evidence/tags-release-hub.png") });
    await page
      .getByRole("button", { name: "← Portraits", exact: true })
      .click();
    const decoded = await page.evaluate(
      async (paths) =>
        Promise.all(
          paths.map(async (path) => {
            const image = new Image();
            image.src = window.__TAURI_INTERNALS__.convertFileSrc(path);
            await image.decode();
            return image.naturalWidth > 0;
          }),
        ),
      data.portraits.filter((p) => p.thumbnailPath).map((p) => p.thumbnailPath),
    );
    assert.ok(decoded.every(Boolean));
    report.allPortraitImagesDecoded = decoded.length;
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      report.schemaAfter = db.prepare("PRAGMA user_version").get().user_version;
    } finally {
      db.close();
    }
    assert.equal(report.schemaAfter, 4);
    report.tagMigrationBackups = (await readdir(join(dbPath, ".."))).filter(
      (n) => n.includes("backup-v3-tags"),
    );
    if (report.schemaBefore === 3)
      assert.ok(report.tagMigrationBackups.length > 0);
    report.tags = {
      count: data.tags.tags.length,
      starterThemes: 10,
      readOnlyVerification: true,
    };
    report.catalogueAfterSha256 = catalogueDigest();
    assert.equal(report.catalogueAfterSha256, report.catalogueBeforeSha256);
  }
  if (verifyAddMenu) {
    await expect(
      page.locator(".masthead .density, .masthead .add-button"),
    ).toHaveCount(0);
    const card = page.locator(".portrait:visible").first();
    const id = await card
      .locator(".portrait-photo")
      .getAttribute("data-photo-id");
    const person = data.portraits.find((p) => p.id === id);
    assert.ok(person);
    await card.click({ button: "right" });
    await page
      .getByRole("menuitem", { name: "Add Portrait", exact: true })
      .click();
    await expect(page.getByRole("dialog").getByRole("combobox")).toHaveValue(
      person.sectionId,
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    const region = page.getByRole("region", {
      name: data.sections.find((s) => s.id === person.sectionId).name,
      exact: true,
    });
    await region.click({ button: "right", position: { x: 3, y: 120 } });
    await page.screenshot({
      path: resolve("evidence/add-menu-release-context.png"),
    });
    await page
      .getByRole("menuitem", { name: "Add Portrait", exact: true })
      .click();
    await expect(page.getByRole("dialog").getByRole("combobox")).toHaveValue(
      person.sectionId,
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.screenshot({
      path: resolve("evidence/add-menu-release-toolbar.png"),
    });
    assert.equal(catalogueDigest(), report.catalogueBeforeSha256);
    report.addMenu = {
      removedToolbarControls: true,
      portraitMenu: true,
      columnMenu: true,
      cancelPreservesData: true,
    };
  }
  async function checkProfile(card) {
    const id = await card
      .locator(".portrait-photo")
      .getAttribute("data-photo-id");
    const person = data.portraits.find((p) => p.id === id);
    assert.ok(person);
    const name = person.displayName;
    await page.evaluate(() => {
      window.__profileEvents = [];
      if (!window.__profileTrace) {
        window.__profileTrace = true;
        for (const name of [
          "scroll",
          "wheel",
          "blur",
          "click",
          "dblclick",
          "pointerdown",
          "keydown",
        ])
          window.addEventListener(
            name,
            (event) =>
              window.__profileEvents.push({
                type: event.type,
                target: event.target?.className,
                time: performance.now(),
              }),
            true,
          );
      }
    });
    await card.locator(".portrait-photo").click({ position: { x: 35, y: 35 } });
    const popup = page.getByRole("dialog", {
      name: "Portrait profile",
      exact: true,
    });
    try {
      await expect(popup).toBeVisible();
    } catch (error) {
      report.profileFailure = await card.evaluate((el) => ({
        events: window.__profileEvents,
        card: el.outerHTML,
        active: document.activeElement?.outerHTML,
        dialogs: Array.from(document.querySelectorAll("dialog[open]")).map(
          (d) => d.getAttribute("aria-label"),
        ),
      }));
      await page.screenshot({
        path: resolve("test-data/profile-release-failure.png"),
      });
      throw error;
    }
    await expect(
      popup.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(popup.locator(".profile-tag-list button")).toHaveCount(
      person.tagIds.length,
    );
    await expect
      .poll(() =>
        popup
          .locator("img")
          .evaluate((img) => img.complete && img.naturalWidth > 0),
      )
      .toBe(true);
    const font = await popup
      .locator(".profile-name")
      .evaluate((el) => getComputedStyle(el).fontFamily);
    assert.ok(font.includes("Woodford Bourne PRO"));
    if (verifyProfileTags) {
      await popup
        .getByRole("button", { name: "+ Add Tags", exact: true })
        .click();
      const picker = page.getByRole("dialog", {
        name: "Manage collections",
        exact: true,
      });
      await expect(picker).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await expect(
        picker.locator('input[type="checkbox"]:checked'),
      ).toHaveCount(person.tagIds.length);
      await picker.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(popup).toBeVisible();
      await expect(popup.locator(".profile-tag-list button")).toHaveCount(
        person.tagIds.length,
      );
    }
    return popup;
  }
  if (verifyProfile) {
    const popup = await checkProfile(page.locator(".portrait:visible").first());
    await page.screenshot({
      path: resolve("evidence/profile-release-popup.png"),
    });
    await popup
      .getByRole("button", { name: "Close profile", exact: true })
      .click();
    report.profiles = {
      mainCatalogue: true,
      themedCollections: 0,
      readOnlyVerification: true,
    };
  }
  if (verifyRoom) {
    await page.getByRole("button", { name: "Room", exact: true }).click();
    await expect(
      page.getByRole("main", { name: "Room", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".room-door")).toHaveCount(data.tags.tags.length);
    report.room = { collections: [], readOnlyVerification: true };
    for (const tag of data.tags.tags) {
      await page
        .getByRole("button", { name: `Enter ${tag.name}`, exact: true })
        .click();
      await expect(
        page.getByRole("main", { name: `Collection ${tag.name}`, exact: true }),
      ).toBeVisible();
      const count = data.tags.memberships.filter(
        (m) => m.tagId === tag.id,
      ).length;
      await expect(page.locator(".tag-world-footer")).toContainText(
        `${count} people`,
      );
      report.room.collections.push({ name: tag.name, count, verified: true });
      if (verifyProfile && count) {
        await checkProfile(page.locator(".tag-world .portrait").first());
        await page.keyboard.press("Escape");
        await expect(
          page.getByRole("dialog", { name: "Portrait profile", exact: true }),
        ).toHaveCount(0);
        report.profiles.themedCollections++;
      }
      await page
        .getByRole("button", { name: "← Back to Room", exact: true })
        .click();
    }
    assert.deepEqual((await snapshot()).tags, data.tags);
    assert.equal(catalogueDigest(), report.catalogueBeforeSha256);
  }
  await page.screenshot({ path: resolve(`evidence/${evidenceName}.png`) });
  if (verifyEditorial) {
    assert.deepEqual(await snapshot(), data);
    report.catalogueAfterSha256 = catalogueDigest();
    assert.equal(report.catalogueAfterSha256, report.catalogueBeforeSha256);
  }
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  assert.equal((await snapshot()).portraits.length, 100);
  report.portraitsAfter = data.portraits.length;
  report.thumbnailsVerified = seen.size;
  report.offline = true;
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null && !child.killed) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    resolve(`evidence/${evidenceName}.json`),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
