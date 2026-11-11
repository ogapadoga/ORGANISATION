import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/boards-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [], layouts: [] };
const captureExternal =
  process.env.ORGANISATION_STRESS_NO_EXTERNAL_APPS === "1";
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
      ...(seed ? { ORGANISATION_SEED: "50" } : {}),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9343",
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9343/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9343");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 20000 });
}
async function stop() {
  await browser?.close();
  if (child && child.exitCode === null && !child.killed) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  // WebView2 can briefly outlive its owner. Wait for the old debugger to leave
  // before restarting, otherwise start() can attach to the exiting instance.
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch("http://127.0.0.1:9343/json/version");
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The previous isolated WebView debugger did not shut down.");
}
async function check(name, run) {
  await run();
  report.checks.push({ name, status: "PASS" });
  console.log(`PASS ${name}`);
}
const titles = [
  "Brand Vision Board",
  "Creative Project Notes",
  "Client Welcome Flow",
  "Italy Retreat Plan",
  "Content Planning Board",
  "Long Term Goals",
  "Studio Mood Ideas",
  "Personal Growth Plans",
  "Sustainability Action Ideas",
  "Team Culture Space",
  "Partnership Opportunity Hub",
  "Meeting Notes Hub",
];
const boardPage = () => page.locator(".boards-page");
const cards = () => boardPage().locator(".board-card");
try {
  await start(true);
  const original = await invoke("load_catalogue");
  await check(
    "Boards is reachable, initially empty, and preserves the portrait view",
    async () => {
      await page.getByRole("button", { name: "Blush", exact: true }).click();
      await expect
        .poll(
          async () => (await invoke("load_catalogue")).settings.portrait_size,
        )
        .toBe(72);
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Your boards start here" }),
      ).toBeVisible();
      assert.equal((await invoke("load_boards")).length, 0);
      await page
        .getByRole("button", { name: "‹ Portraits", exact: true })
        .click();
      await expect(page.getByRole("region", { name: "Blush" })).toBeVisible();
      assert.equal(await page.getByRole("region").count(), 1);
      await page.getByRole("button", { name: "ALL", exact: true }).click();
    },
  );
  // Focusing a portrait category intentionally returns the canvas to 100%.
  // Board operations must preserve that resulting setting, not the prior zoom.
  const portraitSettings = (await invoke("load_catalogue")).settings;
  report.portraitSettingsAfterFocus = {
    portrait_size: portraitSettings.portrait_size,
    show_folder_action: portraitSettings.show_folder_action,
  };
  const ids = [];
  for (const title of titles)
    ids.push(
      await invoke("save_board", {
        input: {
          id: null,
          sectionId: "boards",
          displayName: title,
          notes: `Notes about ${title}`,
          linkedFolderPath: null,
        },
        displayTitle: title,
        thumbnailSource: null,
      }),
    );
  await invoke("save_settings", {
    sections: [],
    values: { boards_sort: "manual" },
  });
  await page.reload();
  await page.getByRole("button", { name: "Boards", exact: true }).click();
  await expect(cards()).toHaveCount(12);
  await page.evaluate(() => document.fonts.ready);
  const session = await browser.contexts()[0].newCDPSession(page);
  report.nativeDevicePixelRatio = await page.evaluate(() => devicePixelRatio);
  await page.screenshot({ path: "evidence/boards-windows-scaling.png" });
  await check(
    "Three landscape cards per row, responsive columns, visible foreground titles and local Bold font",
    async () => {
      await session.send("DOM.enable");
      await session.send("CSS.enable");
      const { root: dom } = await session.send("DOM.getDocument");
      const { nodeId } = await session.send("DOM.querySelector", {
        nodeId: dom.nodeId,
        selector: ".board-title",
      });
      const { fonts } = await session.send("CSS.getPlatformFontsForNode", {
        nodeId,
      });
      assert.ok(
        fonts.some(
          (f) =>
            f.postScriptName === "WoodfordBournePRO-Bold" &&
            f.isCustomFont &&
            f.glyphCount > 0,
        ),
      );
      report.fonts = fonts;
      for (const [width, height, columns] of [
        [1672, 940, 3],
        [1366, 768, 3],
        [1920, 1080, 3],
        [1000, 768, 2],
      ]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await page.waitForTimeout(200);
        const layout = await page.evaluate(() => {
          const card = document.querySelector(".board-card"),
            r = card.getBoundingClientRect(),
            row = card.parentElement;
          return {
            width: innerWidth,
            columns: row.children.length,
            cardWidth: r.width,
            cardHeight: r.height,
            overflow: document.documentElement.scrollWidth > innerWidth,
            titles: [...document.querySelectorAll(".board-title")].map(
              (el) => ({
                text: el.textContent,
                clipped: el.scrollHeight > el.clientHeight + 1,
                transform: getComputedStyle(el).textTransform,
                z: getComputedStyle(el).zIndex,
              }),
            ),
            heading: {
              font: getComputedStyle(document.querySelector(".boards-page h1"))
                .fontFamily,
              color: getComputedStyle(document.querySelector(".boards-page h1"))
                .color,
            },
          };
        });
        assert.equal(layout.columns, columns);
        assert.equal(layout.overflow, false);
        assert.ok(
          Math.abs(layout.cardHeight - Math.max(150, layout.cardWidth / 2.9)) <
            1,
        );
        assert.ok(
          layout.titles.every(
            (t) => !t.clipped && t.transform === "uppercase" && t.z === "2",
          ),
        );
        assert.ok(layout.heading.font.includes("Tenez Test"));
        report.layouts.push(layout);
        await page.screenshot({
          path: `evidence/boards-${width}x${height}.png`,
        });
      }
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 1672,
        height: 940,
        deviceScaleFactor: 1,
        mobile: false,
      });
    },
  );
  let added;
  const folder = join(root, "Linked folder O'Neil 空间");
  await mkdir(folder);
  await writeFile(join(folder, "precious.txt"), "keep");
  await check(
    "New item and edit preserve the full name separately from the short title",
    async () => {
      await page.getByRole("button", { name: "New item", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Full name", exact: true })
        .fill("A much longer saved project name with details");
      await page
        .getByRole("textbox", { name: "Display title", exact: true })
        .fill("Fresh Project Board");
      await page
        .getByRole("textbox", { name: "Notes", exact: true })
        .fill("Unique searchable memorandum");
      await page
        .getByRole("textbox", { name: "Linked folder", exact: true })
        .fill(folder);
      await page
        .getByRole("button", { name: "Save item", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      added = (await invoke("load_boards")).find(
        (p) => p.displayTitle === "Fresh Project Board",
      );
      assert.ok(added);
      await page
        .getByRole("textbox", { name: "Search boards" })
        .fill("memorandum");
      await expect(cards()).toHaveCount(1);
      await cards().first().click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Edit item", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Display title", exact: true })
        .fill("Changed Project Board");
      await page
        .getByRole("button", { name: "Save item", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      const saved = (await invoke("load_boards")).find(
        (p) => p.id === added.id,
      );
      assert.equal(saved.displayName, added.displayName);
      assert.equal(saved.displayTitle, "Changed Project Board");
      added = saved;
    },
  );
  await check(
    captureExternal
      ? "Folder button and double click reach native validation/status with captured OS dispatch; missing paths remain recoverable"
      : "Folder button and double click use native Windows opening; missing paths remain recoverable",
    async () => {
      await cards().first().dblclick();
      await expect
        .poll(
          async () =>
            (await invoke("load_boards")).find((p) => p.id === added.id)
              .lastOpenedAt,
        )
        .not.toBeNull();
      await page
        .getByRole("button", {
          name: `Open folder for ${added.displayName}`,
          exact: true,
        })
        .click();
      if (captureExternal) {
        await expect
          .poll(
            async () =>
              (await readFile(join(root, "stress-folder-open.jsonl"), "utf8"))
                .trim()
                .split("\n").length,
          )
          .toBe(2);
        const captures = (
          await readFile(join(root, "stress-folder-open.jsonl"), "utf8")
        )
          .trim()
          .split("\n")
          .map(JSON.parse);
        assert.ok(
          captures.every(
            (row) =>
              row.mode === "captured-no-os-launch" &&
              row.path.endsWith("Linked folder O'Neil 空间"),
          ),
        );
        report.externalDispatch = {
          mode: "captured-no-os-launch",
          requests: captures.length,
          osDeliveryCertified: false,
        };
      }
      await invoke("save_board", {
        input: { ...added, linkedFolderPath: join(root, "absent") },
        displayTitle: added.displayTitle,
        thumbnailSource: null,
      });
      assert.equal(
        (await invoke("refresh_folder", { id: added.id, kind: "board" }))
          .status,
        "missing",
      );
      await page.reload();
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Search boards" })
        .fill("memorandum");
      await expect(
        page.getByRole("button", {
          name: `Relink folder for ${added.displayName}`,
          exact: true,
        }),
      ).toBeVisible();
      await cards().first().dblclick();
      await expect(
        page.getByRole("dialog", { name: "Edit item" }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Linked folder", exact: true }),
      ).toHaveValue(join(root, "absent"));
      await page
        .getByRole("textbox", { name: "Linked folder", exact: true })
        .fill(folder);
      await page
        .getByRole("button", { name: "Save item", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
    },
  );
  await check(
    "Local cover import/replacement, invalid image rejection and missing image fallback",
    async () => {
      const source = join(root, "source-cover.png");
      await cards()
        .first()
        .locator(".board-cover")
        .screenshot({ path: source });
      const bytes = await readFile(source);
      await invoke("save_board", {
        input: added,
        displayTitle: added.displayTitle,
        thumbnailSource: source,
      });
      let saved = (await invoke("load_boards")).find((p) => p.id === added.id);
      assert.ok(saved.thumbnailPath);
      assert.deepEqual(await readFile(source), bytes);
      const firstCopy = saved.thumbnailPath;
      const firstBytes = await readFile(firstCopy);
      await invoke("save_board", {
        input: saved,
        displayTitle: saved.displayTitle,
        thumbnailSource: source,
      });
      saved = (await invoke("load_boards")).find((p) => p.id === added.id);
      assert.notEqual(saved.thumbnailPath, firstCopy);
      assert.deepEqual(await readFile(firstCopy), firstBytes);
      const replacement = saved.thumbnailPath;
      const replacementBytes = await readFile(replacement);
      await invoke("catalogue_tools", { action: { kind: "undo" } });
      assert.equal(
        (await invoke("load_boards")).find((p) => p.id === added.id)
          .thumbnailPath,
        firstCopy,
      );
      assert.deepEqual(await readFile(firstCopy), firstBytes);
      assert.deepEqual(await readFile(replacement), replacementBytes);
      await invoke("catalogue_tools", { action: { kind: "redo" } });
      assert.equal(
        (await invoke("load_boards")).find((p) => p.id === added.id)
          .thumbnailPath,
        replacement,
      );
      assert.deepEqual(await readFile(source), bytes);
      const invalid = join(root, "invalid.png");
      await writeFile(invalid, "invalid");
      await assert.rejects(
        invoke("save_board", {
          input: saved,
          displayTitle: saved.displayTitle,
          thumbnailSource: invalid,
        }),
      );
      assert.equal(
        (await invoke("load_boards")).find((p) => p.id === added.id)
          .thumbnailPath,
        saved.thumbnailPath,
      );
      await unlink(source);
      await page.reload();
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Search boards" })
        .fill("memorandum");
      await expect
        .poll(() =>
          cards()
            .first()
            .locator("img")
            .evaluate((el) => el.complete && el.naturalWidth > 0),
        )
        .toBeTruthy();
      await unlink(saved.thumbnailPath);
      await page.reload();
      await page.getByRole("button", { name: "Boards", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Search boards" })
        .fill("memorandum");
      await expect
        .poll(() =>
          cards()
            .first()
            .locator("img")
            .evaluate((el) => el.complete && el.naturalWidth > 0),
        )
        .toBeTruthy();
      assert.ok(
        (await cards().first().locator("img").getAttribute("src")).startsWith(
          "data:image/svg",
        ),
      );
    },
  );
  await check(
    "Search, actual update sorting, manual drag and keyboard menu ordering",
    async () => {
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Sort items" })
        .selectOption("updated");
      await expect(cards().first()).toHaveAttribute(
        "aria-label",
        added.displayName,
      );
      await page
        .getByRole("combobox", { name: "Sort items" })
        .selectOption("manual");
      await expect(cards().first()).toHaveAttribute("aria-label", titles[0]);
      await cards().nth(2).dragTo(cards().nth(0));
      await expect
        .poll(async () => (await invoke("load_boards"))[0].id)
        .toBe(ids[2]);
      await cards().first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Move later" }).click();
      await expect
        .poll(async () => (await invoke("load_boards"))[0].id)
        .toBe(ids[0]);
      await page.getByRole("textbox", { name: "Search boards" }).fill("VISION");
      await expect(cards()).toHaveCount(1);
      await expect(cards().first()).toHaveAttribute("draggable", "false");
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
    },
  );
  await check(
    "Category rename persists without changing portrait sections",
    async () => {
      await page
        .getByRole("button", { name: "Category settings", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Category name" })
        .fill("Studio Boards");
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await expect(page.locator(".boards-category")).toHaveText(
        "Studio Boards",
      );
    },
  );
  const beforeRestart = await invoke("load_boards");
  await stop();
  await start();
  await check(
    "Restart keeps portrait startup, board data, name and ordering",
    async () => {
      assert.equal(await page.getByRole("region").count(), 3);
      await page
        .getByRole("button", { name: "Studio Boards", exact: true })
        .click();
      const after = await invoke("load_boards");
      assert.deepEqual(
        after.map((p) => [
          p.id,
          p.displayName,
          p.displayTitle,
          p.thumbnailPath,
          p.linkedFolderPath,
          p.sortOrder,
          p.updatedAt,
        ]),
        beforeRestart.map((p) => [
          p.id,
          p.displayName,
          p.displayTitle,
          p.thumbnailPath,
          p.linkedFolderPath,
          p.sortOrder,
          p.updatedAt,
        ]),
      );
    },
  );
  await check(
    "Safe card removal preserves linked files; existing portraits and settings survive",
    async () => {
      await page
        .getByRole("textbox", { name: "Search boards" })
        .fill("memorandum");
      await cards().first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Delete card" }).click();
      await expect(page.getByRole("dialog")).toContainText(
        "It does not delete the linked folder or its files",
      );
      await page
        .getByRole("button", { name: "Delete card", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal(
        await readFile(join(folder, "precious.txt"), "utf8"),
        "keep",
      );
      const current = await invoke("load_catalogue");
      assert.deepEqual(current.portraits, original.portraits);
      assert.deepEqual(current.sections, original.sections);
      for (const key of ["portrait_size", "show_folder_action"])
        assert.deepEqual(current.settings[key], portraitSettings[key]);
    },
  );
  await browser.contexts()[0].setOffline(true);
  await page.reload();
  await page
    .getByRole("button", { name: "Studio Boards", exact: true })
    .click();
  await expect(cards()).toHaveCount(12);
  assert.equal(report.errors.length, 0);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.error = String(e.stack ?? e);
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    "evidence/boards-native.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(report.status, report.error ?? "");
}
