import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const root = resolve(`test-data/customise-${Date.now()}`),
  port = 9347;
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function start(seed = false) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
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
}
async function stop() {
  await browser?.close();
  if (child?.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Debugger did not stop");
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
const open = () =>
  page.getByRole("button", { name: "Customise", exact: true }).click();
const navigate = (name) =>
  page
    .getByRole("navigation", { name: "Application pages" })
    .getByRole("button", { name, exact: true })
    .click();
const slider = (name) => page.getByRole("slider", { name, exact: true });
const colour = (name) => page.getByRole("textbox", { name, exact: true });
async function tint(locator) {
  return locator.evaluate((el) => {
    const p = getComputedStyle(el, "::after"),
      s = getComputedStyle(el);
    return {
      opacity: p.opacity,
      colour: p.backgroundColor,
      pointer: p.pointerEvents,
      content: p.content,
      radius: s.borderRadius,
      shadow: s.boxShadow,
    };
  });
}
const hash = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
async function files() {
  const result = {};
  for (const name of await readdir(join(root, "thumbnails")))
    result[name] = await hash(join(root, "thumbnails", name));
  return result;
}
try {
  await start(true);
  const source = resolve("demo/portraits/001.jpg"),
    sourceHash = await hash(source);
  let initial = await invoke("load_catalogue");
  for (const p of initial.portraits.slice(0, 18))
    await invoke("save_portrait", {
      input: { ...p, id: p.id },
      thumbnailSource: source,
    });
  await invoke("save_board", {
    input: {
      id: null,
      displayName: "Customise board fixture",
      sectionId: "boards",
      linkedFolderPath: null,
      notes: "Preserve this",
    },
    displayTitle: "A Quiet Studio",
    thumbnailSource: source,
  });
  await page.reload();
  initial = await invoke("load_catalogue");
  const boardBefore = await invoke("load_boards"),
    imagesBefore = await files();
  await check(
    "Real navigation, three saved category controls, requested defaults and no preview or intro",
    async () => {
      await expect(page.locator(".app:not([hidden]) .brand")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Boards", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Customise", exact: true }),
      ).toBeVisible();
      await open();
      await expect(
        page.getByRole("main", { name: "Appearance appearance" }),
      ).toBeVisible();
      await expect(
        page.locator(".customise-colours input[type=color]"),
      ).toHaveCount(initial.sections.length);
      for (const s of initial.sections)
        await expect(colour(s.name)).toHaveValue(s.color.toUpperCase());
      await expect(
        page.getByRole("combobox", { name: "Headings" }),
      ).toHaveValue("playfair");
      await expect(
        page.getByRole("combobox", { name: "Body text" }),
      ).toHaveValue("inter");
      await expect(page.getByRole("switch")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await expect(slider("Overlay strength")).toHaveValue("22");
      await expect(slider("Corner radius")).toHaveValue("12");
      await expect(slider("Shadow")).toHaveValue("8");
      await expect(
        page.locator(".customise-panel img,.customise-panel canvas"),
      ).toHaveCount(0);
      assert.equal(
        await page
          .locator(".customise-panel")
          .innerText()
          .then((s) => /Tailor ORGANISATION|Preview|CUSTOMISE/.test(s)),
        false,
      );
    },
  );
  await check(
    "Desktop reference layout at 1366×768 and 1920×1080, local font rendering and keyboard controls",
    async () => {
      const session = await browser.contexts()[0].newCDPSession(page);
      for (const [width, height] of [
        [1366, 768],
        [1920, 1080],
      ]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await page.evaluate(() => document.fonts.ready);
        await expect(slider("Shadow")).toBeInViewport();
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        await page.screenshot({ path: `evidence/customise-${width}.png` });
      }
      await session.send("DOM.enable");
      await session.send("CSS.enable");
      const { root: dom } = await session.send("DOM.getDocument");
      for (const [selector, family] of [
        ["#colour-heading", "Playfair Display"],
        [".customise-panel p", "Inter"],
      ]) {
        const { nodeId } = await session.send("DOM.querySelector", {
          nodeId: dom.nodeId,
          selector,
        });
        const fonts = await session.send("CSS.getPlatformFontsForNode", {
          nodeId,
        });
        assert.ok(
          fonts.fonts.some((f) => f.familyName === family && f.isCustomFont),
        );
      }
      await slider("Shadow").focus();
      await slider("Shadow").press("ArrowRight");
      await expect(slider("Shadow")).toHaveValue("9");
      await session.send("Emulation.clearDeviceMetricsOverride");
    },
  );
  await check(
    "Validated colours edit by stable category ID with exact backgrounds and readable contrast in both modes",
    async () => {
      await colour("Blush").fill("#12");
      await colour("Blush").press("Tab");
      await expect(page.getByRole("alert")).toBeVisible();
      assert.equal(
        (await invoke("load_catalogue")).sections.find((s) => s.id === "blush")
          .color,
        initial.sections.find((s) => s.id === "blush").color,
      );
      await colour("Blush").fill("#112233");
      await colour("Blush").press("Enter");
      await navigate("Portraits");
      await expect(page.getByRole("region", { name: "Blush" })).toHaveCSS(
        "background-color",
        "rgb(17, 34, 51)",
      );
      await expect(page.getByRole("region", { name: "Blush" })).toHaveCSS(
        "color",
        "rgb(255, 255, 255)",
      );
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await expect(page.getByRole("region")).toHaveCount(1);
      await expect(page.getByRole("region")).toHaveCSS(
        "background-color",
        "rgb(17, 34, 51)",
      );
      await page.getByRole("button", { name: "ALL", exact: true }).click();
    },
  );
  await check(
    "Overlay, radius and shadow apply once to portrait images and leave names/actions above tint",
    async () => {
      const photo = page.locator(".portrait-photo.thumbnail-image").first();
      let effect = await tint(photo);
      assert.deepEqual(effect, {
        opacity: "0.22",
        colour: "rgb(250, 215, 206)",
        pointer: "none",
        content: '""',
        radius: "12px",
        shadow: "rgba(0, 0, 0, 0.09) 0px 2px 6px 0px",
      });
      await photo.click();
      await expect(page.getByRole("option").first()).toHaveAttribute(
        "aria-selected",
        "true",
      );
      assert.equal(
        await photo
          .locator(".folder-action")
          .evaluate((el) => getComputedStyle(el).zIndex),
        "3",
      );
      await open();
      await colour("Overlay colour").fill("#44aabb");
      await colour("Overlay colour").press("Enter");
      await slider("Overlay strength").fill("64");
      await slider("Corner radius").fill("25");
      await slider("Shadow").fill("20");
      await navigate("Portraits");
      effect = await tint(photo);
      assert.equal(effect.opacity, "0.64");
      assert.equal(effect.colour, "rgb(68, 170, 187)");
      assert.equal(effect.radius, "25px");
      assert.ok(effect.shadow.includes("0.2"));
      assert.equal(
        await page
          .locator(".portrait-name")
          .first()
          .evaluate((el) => getComputedStyle(el).fontFamily.includes("Inter")),
        true,
      );
    },
  );
  await check(
    "Landscape thumbnails share appearance, keep their layout and preserve board title overrides",
    async () => {
      await open();
      await navigate("Boards");
      const card = page.getByRole("option", {
        name: "Customise board fixture",
      });
      await expect(card).toBeVisible();
      assert.equal((await tint(card)).opacity, "0.64");
      assert.equal((await tint(card)).radius, "25px");
      assert.equal(
        await card
          .locator(".board-title")
          .evaluate((el) => getComputedStyle(el).zIndex),
        "2",
      );
      assert.equal(
        await card
          .locator(".board-title")
          .evaluate((el) =>
            getComputedStyle(el).fontFamily.includes("Woodford"),
          ),
        true,
      );
      await card.click();
      const box = await card.boundingBox();
      assert.ok(box.width / box.height > 2);
      await open();
      await page.getByRole("switch").click();
      await expect(slider("Overlay strength")).toBeDisabled();
      await expect(colour("Overlay colour")).toBeDisabled();
      await navigate("Boards");
      assert.equal((await tint(card)).opacity, "0");
      await open();
      await page.getByRole("switch").click();
      await expect(slider("Overlay strength")).toHaveValue("64");
      await slider("Overlay strength").fill("0");
      await slider("Shadow").fill("0");
      await slider("Corner radius").fill("0");
      await navigate("Boards");
      assert.equal((await tint(card)).opacity, "0");
      assert.equal((await tint(card)).shadow, "none");
      assert.equal((await tint(card)).radius, "0px");
    },
  );
  await check(
    "Heading/body changes remain immediate, including editorial names",
    async () => {
      await open();
      await page
        .getByRole("combobox", { name: "Headings" })
        .selectOption("tenez");
      await page
        .getByRole("combobox", { name: "Body text" })
        .selectOption("segoe");
      await expect(page.locator("#colour-heading")).toHaveCSS(
        "font-family",
        '"Tenez Test", Georgia, serif',
      );
      await navigate("Portraits");
      await expect(page.locator(".section-heading h2").first()).toHaveCSS(
        "font-family",
        '"Tenez Test", Georgia, serif',
      );
      assert.ok(
        await page
          .locator(".portrait-name")
          .first()
          .evaluate((el) =>
            getComputedStyle(el).fontFamily.includes("Segoe UI"),
          ),
      );
      assert.ok(
        await page
          .locator("h1")
          .first()
          .evaluate((el) => getComputedStyle(el).fontFamily.includes("Tenez")),
      );
    },
  );
  await check(
    "Storage failures are visible and the next edit retries successfully",
    async () => {
      const db = new DatabaseSync(join(root, "catalogue.sqlite3"));
      db.exec(
        "CREATE TRIGGER fail_appearance BEFORE INSERT ON settings WHEN NEW.key = 'thumbnail_shadow' BEGIN SELECT RAISE(ABORT, 'Simulated appearance failure'); END;",
      );
      await open();
      await slider("Shadow").fill("14");
      await slider("Shadow").press("Tab");
      await expect(page.locator(".toast")).toContainText("could not be saved");
      db.exec("DROP TRIGGER fail_appearance");
      db.close();
      await slider("Shadow").fill("15");
      await slider("Shadow").press("Tab");
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).settings.thumbnail_shadow,
        )
        .toBe(15);
    },
  );
  await check(
    "Saved colours survive category reordering and renaming without rewriting unrelated records",
    async () => {
      await navigate("Portraits");
      const db = new DatabaseSync(join(root, "catalogue.sqlite3"));
      db.exec(
        "UPDATE sections SET position=CASE id WHEN 'blush' THEN 2 WHEN 'cream' THEN 0 ELSE 1 END; UPDATE sections SET name='Rose' WHERE id='blush';",
      );
      db.close();
      await page.reload();
      await open();
      await expect(colour("Rose")).toHaveValue("#112233");
      await expect(
        page.locator(".customise-colours > div").first().locator("label"),
      ).toHaveText("Cream");
      assert.deepEqual(
        (await invoke("load_catalogue")).portraits,
        initial.portraits,
      );
      assert.deepEqual(await invoke("load_boards"), boardBefore);
      assert.deepEqual(await files(), imagesBefore);
      assert.equal(await hash(source), sourceHash);
    },
  );
  await check(
    "Full process restart retains all appearance preferences offline",
    async () => {
      await slider("Overlay strength").fill("37");
      await slider("Corner radius").fill("16");
      execFileSync("powershell.exe", [
        "-NoProfile",
        "-Command",
        `(Get-Process -Id ${child.pid}).CloseMainWindow()`,
      ]);
      await expect
        .poll(() => child.exitCode, { timeout: 10000 })
        .not.toBe(null);
      await stop();
      await start();
      await browser.contexts()[0].setOffline(true);
      await page.reload();
      await open();
      await expect(colour("Rose")).toHaveValue("#112233");
      await expect(colour("Overlay colour")).toHaveValue("#44AABB");
      await expect(slider("Overlay strength")).toHaveValue("37");
      await expect(slider("Corner radius")).toHaveValue("16");
      await expect(slider("Shadow")).toHaveValue("15");
      await expect(
        page.getByRole("combobox", { name: "Headings" }),
      ).toHaveValue("tenez");
      await expect(
        page.getByRole("combobox", { name: "Body text" }),
      ).toHaveValue("segoe");
    },
  );
  await check(
    "Crop source canvas stays untinted, Cancel and search retain image bytes and catalogue",
    async () => {
      await navigate("Portraits");
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill(initial.portraits[0].displayName);
      await page.getByRole("option").first().click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Adjust thumbnail", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Done", exact: true }),
      ).toBeEnabled();
      assert.equal(
        await page
          .locator(".crop-workspace")
          .evaluate((el) => getComputedStyle(el, "::after").content),
        "none",
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.deepEqual(
        (await invoke("load_catalogue")).portraits,
        initial.portraits,
      );
      assert.deepEqual(await files(), imagesBefore);
      assert.equal(await hash(source), sourceHash);
    },
  );
  await check(
    "Thirty-six pastels per column save independently and survive restart",
    async () => {
      await open();
      const selected = [
        { name: "Rose", choice: "Mint", hex: "#DDF1E5" },
        { name: "Powder", choice: "Lavender", hex: "#E9E0F5" },
        { name: "Cream", choice: "Rosewater", hex: "#F9E4E8" },
      ];
      const portraitsBefore = (await invoke("load_catalogue")).portraits;
      for (const item of selected) {
        const field = page
          .locator(".customise-colours .customise-colour")
          .filter({ has: page.getByText(item.name, { exact: true }) });
        await field
          .getByRole("button", { name: "Choose from 36 pastels" })
          .click();
        await expect(field.locator(".column-palette-swatch")).toHaveCount(36);
        if (item.name === "Cream")
          await page.screenshot({
            path: "evidence/column-palette-choices.png",
          });
        await field
          .getByRole("button", {
            name: `${item.name}: ${item.choice} ${item.hex}`,
          })
          .click();
        await expect(colour(item.name)).toHaveValue(item.hex);
        await expect(field.locator(".column-palette")).toHaveCount(0);
      }
      await page.screenshot({ path: "evidence/column-palette-customise.png" });
      await navigate("Portraits");
      for (const item of selected) {
        await expect(page.getByRole("region", { name: item.name })).toHaveCSS(
          "background-color",
          `rgb(${[1, 3, 5].map((i) => parseInt(item.hex.slice(i, i + 2), 16)).join(", ")})`,
        );
      }
      await page.screenshot({ path: "evidence/column-palette-gallery.png" });
      await stop();
      await start();
      const saved = await invoke("load_catalogue");
      for (const item of selected)
        assert.equal(
          saved.sections.find((s) => s.name === item.name).color,
          item.hex,
        );
      assert.deepEqual(saved.portraits, portraitsBefore);
      await open();
      for (const item of selected) {
        const field = page
          .locator(".customise-colours .customise-colour")
          .filter({ has: page.getByText(item.name, { exact: true }) });
        await field
          .getByRole("button", { name: "Choose from 36 pastels" })
          .click();
        await expect(
          field.getByRole("button", {
            name: `${item.name}: ${item.choice} ${item.hex}`,
          }),
        ).toHaveAttribute("aria-pressed", "true");
        await page.keyboard.press("Escape");
        await expect(field.locator(".column-palette")).toHaveCount(0);
      }
      assert.deepEqual(await files(), imagesBefore);
      assert.equal(await hash(source), sourceHash);
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  console.error(e);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/customise-native.json",
    JSON.stringify(report, null, 2),
  );
}
