import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, copyFile, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve(`test-data/laptop-transfer-${Date.now()}`);
const outbound = join(root, "outbound.organisation-backup"),
  returning = join(root, "returning.organisation-backup");
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page, kind, dialogOpen, dialogSave;
let launchCount = 0;
const portBase = 20000 + Math.floor(Math.random() * 20000);
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const card = (id) =>
  page.locator(`[data-portrait-id="${id}"]`).filter({ visible: true }).first();
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
async function start(edition) {
  kind = edition;
  const data = join(root, edition),
    port = portBase + launchCount++;
  await mkdir(data, { recursive: true });
  const env = { ...process.env };
  delete env.ORGANISATION_SEED;
  child = spawn(
    resolve(
      `test-data/${edition === "desktop" ? "desktop" : "laptop"}-bin/organisation.exe`,
    ),
    [],
    {
      windowsHide: true,
      stdio: "ignore",
      env: {
        ...env,
        ORGANISATION_DATA_DIR: data,
        WEBVIEW2_USER_DATA_FOLDER: join(data, `webview-${Date.now()}`),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      },
    },
  );
  for (let index = 0; index < 160; index++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => report.errors.push(String(error)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  browser = null;
  if (child?.exitCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  child = null;
}
async function picker(openValue, saveValue) {
  dialogOpen = openValue;
  dialogSave = saveValue;
  await page.evaluate(
    ({ openValue, saveValue }) => {
      window.__testPicker = { openValue, saveValue };
      if (window.__testOriginalFetch) return;
      window.__testOriginalFetch = window.fetch.bind(window);
      window.fetch = (url, ...args) => {
        const pathname = decodeURIComponent(
          new URL(String(url), location.href).pathname,
        );
        if (
          pathname === "/plugin:dialog|open" ||
          pathname === "/plugin:dialog|save"
        )
          return Promise.resolve(
            new Response(
              JSON.stringify(
                pathname.endsWith("open")
                  ? window.__testPicker.openValue
                  : window.__testPicker.saveValue,
              ),
              {
                headers: {
                  "Content-Type": "application/json",
                  "Tauri-Response": "ok",
                },
              },
            ),
          );
        return window.__testOriginalFetch(url, ...args);
      };
    },
    { openValue, saveValue },
  );
}
async function transferPage() {
  await page
    .getByRole("button", {
      name: kind === "desktop" ? "Backup" : "Transfer",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Export workspace…", exact: true })
    .waitFor();
}
async function portraits() {
  await page.getByRole("button", { name: "Portraits", exact: true }).click();
  await page.locator(".catalogue").waitFor();
}
async function importArrangement(file) {
  await picker(file, dialogSave);
  await page
    .getByRole("button", {
      name: "Import three-column arrangement…",
      exact: true,
    })
    .click();
  const apply = page.getByRole("button", {
    name: "Import arrangement",
    exact: true,
  });
  await expect(apply).toBeDisabled();
  await page.getByRole("checkbox", { name: /safety backup/ }).check();
  await apply.click();
  await page.getByRole("dialog", { name: "Restore complete" }).waitFor();
  await page.getByRole("button", { name: "Done", exact: true }).click();
}
async function exportWorkspace(file) {
  await picker(dialogOpen, file);
  await page
    .getByRole("button", { name: "Export workspace…", exact: true })
    .click();
  await expect
    .poll(async () => {
      try {
        return (await readFile(file)).length;
      } catch (error) {
        if (error.code === "ENOENT") return 0;
        throw error;
      }
    })
    .toBeGreaterThan(100);
  await expect(
    page.getByRole("button", { name: "Export workspace…", exact: true }),
  ).toBeEnabled();
}
try {
  await mkdir(root, { recursive: true });
  const sourceJpg = join(root, "Original portrait Ω.jpg"),
    sourcePng = join(root, "新 Portrait.png"),
    folder = join(root, "Desktop folder Ω");
  await copyFile("demo/portraits/001.jpg", sourceJpg);
  await copyFile("reference/organisation-reference.png", sourcePng);
  await mkdir(folder);
  await writeFile(join(folder, "sentinel.txt"), "unchanged user folder");
  await start("desktop");
  let a, b, extra, newId, expectedOrder;
  await check(
    "Desktop exports a verified workspace with real photos and stable IDs through the UI",
    async () => {
      assert.equal((await snapshot()).edition, "desktop");
      const input = {
        id: null,
        sectionId: "blush",
        displayName: "Desktop A",
        notes: "desktop-only note",
        linkedFolderPath: folder,
      };
      a = await invoke("save_portrait", { input, thumbnailSource: sourceJpg });
      b = await invoke("save_portrait", {
        input: { ...input, displayName: "Desktop B" },
        thumbnailSource: sourceJpg,
      });
      await page.reload();
      await transferPage();
      await exportWorkspace(outbound);
      const details = await invoke("inspect_backup", { path: outbound });
      assert.equal(details.portraitCount, 2);
      assert.equal(details.integrity, "verified");
      extra = await invoke("save_portrait", {
        input: { ...input, sectionId: "cream", displayName: "Desktop only" },
        thumbnailSource: null,
      });
    },
  );
  await stop();
  await start("laptop");
  await check(
    "Laptop starts empty in three columns, has no focus or advanced destinations and ignores category focus",
    async () => {
      const data = await snapshot();
      assert.equal(data.edition, "laptop");
      assert.equal(data.portraits.length, 0);
      assert.equal(data.settings.portrait_columns_blush, 6);
      await expect(page.locator(".section:not([hidden])")).toHaveCount(3);
      for (const name of ["Room", "Tags", "Studio tools", "Customise"])
        await expect(
          page.getByRole("button", { name, exact: true }),
        ).toHaveCount(0);
      await page
        .getByRole("button", { name: "Show Blush category", exact: true })
        .click();
      await expect(page.locator(".section:not([hidden])")).toHaveCount(3);
      await page.keyboard.press("Control+k");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    },
  );
  await check(
    "Laptop previews/imports desktop IDs and portable photos, and creates a safety backup",
    async () => {
      await transferPage();
      await importArrangement(outbound);
      const data = await snapshot();
      assert.deepEqual(
        data.portraits.map((p) => p.id),
        [a, b],
      );
      assert.ok(
        data.portraits.every((p) =>
          p.thumbnailPath
            .replace(/^\\\\\?\\/, "")
            .startsWith(join(root, "laptop")),
        ),
      );
      assert.ok(
        (await invoke("list_backups")).some(
          (backup) => backup.kind === "safety",
        ),
      );
      await portraits();
    },
  );
  await check(
    "Laptop edits a name through the portrait editor and reorders by dragging",
    async () => {
      await card(a).click();
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Laptop Élodie 新");
      await page
        .getByRole("button", { name: "Save portrait", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === a).displayName,
        )
        .toBe("Laptop Élodie 新");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await expect(card(a)).toContainText("Laptop Élodie 新");
      const from = await card(b).boundingBox(),
        to = await card(a).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + 15);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 12, from.y + 17, {
        steps: 4,
      });
      await page.mouse.move(to.x + 1, to.y + 15, { steps: 8 });
      await page.mouse.move(to.x + 1, to.y + 15);
      await expect(page.locator(".portrait-insertion-marker")).toHaveCount(1);
      await page.mouse.up();
      await expect
        .poll(async () =>
          (await snapshot()).portraits
            .filter((p) => p.sectionId === "blush")
            .map((p) => p.id),
        )
        .toEqual([b, a]);
      await card(a).click({ button: "right" });
      await page
        .getByRole("menuitem", { name: "Move to Cream", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await snapshot()).portraits.find((p) => p.id === a).sectionId,
        )
        .toBe("cream");
    },
  );
  await check(
    "Laptop loads a PNG using its filename, saves row counts and exports its arrangement",
    async () => {
      await picker([sourcePng], null);
      await page
        .getByRole("button", { name: "+ Import JPGs or PNGs", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Import 1 portrait", exact: true })
        .click();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(3);
      newId = (await snapshot()).portraits.find(
        (p) => p.displayName === "新 Portrait",
      ).id;
      const count = page.getByRole("spinbutton", {
        name: "Photos per row for Cream",
        exact: true,
      });
      await count.fill("4");
      await count.press("Tab");
      expectedOrder = (await snapshot()).portraits.map((p) => ({
        id: p.id,
        sectionId: p.sectionId,
        name: p.displayName,
        order: p.sortOrder,
      }));
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await page.screenshot({ path: "evidence/laptop-three-columns.png" });
      await transferPage();
      await exportWorkspace(returning);
      await unlink(sourceJpg);
      await unlink(sourcePng);
    },
  );
  await stop();
  await start("desktop");
  await check(
    "Desktop targeted import updates names/photos/order, preserves its folder links and keeps desktop-only portraits",
    async () => {
      await transferPage();
      await importArrangement(returning);
      const data = await snapshot();
      assert.equal(data.portraits.length, 4);
      for (const expected of expectedOrder) {
        const p = data.portraits.find((p) => p.id === expected.id);
        assert.equal(p.displayName, expected.name);
        assert.equal(p.sectionId, expected.sectionId);
        assert.equal(p.sortOrder, expected.order);
        assert.ok((await readFile(p.thumbnailPath)).length > 0);
      }
      assert.equal(
        data.portraits.find((p) => p.id === a).linkedFolderPath,
        folder,
      );
      assert.equal(
        data.portraits.find((p) => p.id === a).notes,
        "desktop-only note",
      );
      assert.ok(
        data.portraits.find((p) => p.id === extra).sortOrder >
          data.portraits.find((p) => p.id === a).sortOrder,
      );
      assert.equal(data.settings.portrait_columns_cream, 4);
      assert.equal(
        await readFile(join(folder, "sentinel.txt"), "utf8"),
        "unchanged user folder",
      );
    },
  );
  await check(
    "Repeated import updates the same IDs without duplicate records; corrupt archives leave data intact",
    async () => {
      await importArrangement(returning);
      assert.equal((await snapshot()).portraits.length, 4);
      const bytes = await readFile(returning);
      bytes[bytes.length - 1] ^= 1;
      const corrupt = join(root, "corrupt.organisation-backup");
      await writeFile(corrupt, bytes);
      const before = (await snapshot()).portraits;
      await assert.rejects(() =>
        invoke("restore_backup", { path: corrupt, mode: "roster" }),
      );
      assert.deepEqual((await snapshot()).portraits, before);
    },
  );
  await portraits();
  await page.getByRole("button", { name: "Reset view", exact: true }).click();
  await page.screenshot({ path: "evidence/laptop-returned-desktop.png" });
  await stop();
  await start("desktop");
  await check(
    "A full desktop restart preserves the imported arrangement and source folder contents",
    async () => {
      const data = await snapshot();
      assert.equal(data.portraits.length, 4);
      assert.equal(
        data.portraits.find((p) => p.id === newId).displayName,
        "新 Portrait",
      );
      assert.equal(data.settings.portrait_columns_cream, 4);
      assert.equal(
        await readFile(join(folder, "sentinel.txt"), "utf8"),
        "unchanged user folder",
      );
    },
  );
  await stop();
  await start("laptop");
  await check(
    "Laptop restart preserves its workspace and fits all three columns at 1180×720 in Dark Mode",
    async () => {
      const data = await snapshot();
      assert.equal(data.portraits.length, 3);
      assert.equal(
        data.portraits.find((p) => p.id === a).displayName,
        "Laptop Élodie 新",
      );
      assert.equal(data.settings.portrait_columns_cream, 4);
      const session = await browser.contexts()[0].newCDPSession(page);
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-ui-theme",
        "dark",
      );
      await expect(page.locator(".section:not([hidden])")).toHaveCount(3);
      await expect
        .poll(() =>
          page.locator(".catalogue").evaluate((element) => {
            const viewport = element.getBoundingClientRect();
            return [
              ...element.querySelectorAll(".section:not([hidden])"),
            ].every((section) => {
              const box = section.getBoundingClientRect();
              return box.left >= viewport.left && box.right <= viewport.right;
            });
          }),
        )
        .toBe(true);
      await page.screenshot({ path: "evidence/laptop-minimum-dark.png" });
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  await writeFile(
    "evidence/laptop-transfer-native.json",
    JSON.stringify(report, null, 2),
  );
  await stop();
}
