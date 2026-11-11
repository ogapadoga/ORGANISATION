import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const root = resolve(`test-data/keep-notes-${Date.now()}`),
  port = 9794;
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
  await browser.contexts()[0].setOffline(true);
}
async function stop() {
  await browser?.close();
  if (child?.exitCode === null) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  await new Promise((r) => setTimeout(r, 350));
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log(`PASS ${name}`);
}
try {
  await start();
  const open = async () => {
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    await page.getByRole("heading", { name: "Notes", exact: true }).waitFor();
  };
  await check(
    "Create a coloured pinned note with labels and a checklist through the imported board",
    async () => {
      await open();
      await page
        .getByRole("button", { name: "New checklist", exact: true })
        .click();
      await page
        .getByLabel("Note title", { exact: true })
        .fill("Local Ideas Ω");
      await page
        .getByLabel("Note text", { exact: true })
        .fill("Organise portrait research");
      await page
        .getByLabel("Checklist item", { exact: true })
        .fill("Choose portraits");
      await page.getByLabel("Note labels", { exact: true }).fill("Work, Ideas");
      await page
        .getByRole("button", { name: "rose note colour", exact: true })
        .click();
      await page.getByRole("button", { name: "Pin note", exact: true }).click();
      await page
        .getByRole("button", { name: "Close note", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Edit Local Ideas Ω", exact: true }),
      ).toBeVisible();
      const notes = await invoke("load_project_notes");
      assert.equal(notes.length, 1);
      assert.equal(notes[0].pinned, true);
      assert.equal(notes[0].color, "rose");
      assert.deepEqual(notes[0].labels, ["Work", "Ideas"]);
    },
  );
  await check(
    "Search checklist/labels, switch grid/list, archive and restore",
    async () => {
      await page
        .getByRole("searchbox", { name: "Search notes" })
        .fill("choose work");
      await expect(page.locator(".note-card")).toHaveCount(1);
      await page
        .getByRole("button", { name: "List view", exact: true })
        .click();
      await page.getByRole("searchbox", { name: "Search notes" }).fill("");
      await page
        .locator(".note-card")
        .getByRole("button", { name: "Archive", exact: true })
        .click();
      await expect(page.locator(".note-card")).toHaveCount(0);
      await page.getByRole("button", { name: /▤ Archive/ }).click();
      await expect(page.locator(".note-card")).toHaveCount(1);
      await page
        .locator(".note-card")
        .getByRole("button", { name: "Unarchive", exact: true })
        .click();
      await page.getByRole("button", { name: /☀ Notes/ }).click();
      await page.screenshot({ path: "evidence/keep-notes-board.png" });
    },
  );
  await check(
    "Trash requires the existing typed Delete guard and supports restoration",
    async () => {
      await page
        .locator(".note-card")
        .getByRole("button", { name: "Trash", exact: true })
        .click();
      const guard = page.getByRole("dialog", {
        name: "Type Delete to continue",
        exact: true,
      });
      await guard.getByLabel("Type Delete", { exact: true }).fill("Delete");
      await guard
        .getByRole("button", { name: "Continue to confirmation", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Move to Trash", exact: true })
        .click();
      await page.getByRole("button", { name: /♲ Trash/ }).click();
      await expect(page.locator(".note-card")).toHaveCount(1);
      await page
        .locator(".note-card")
        .getByRole("button", { name: "Restore", exact: true })
        .click();
    },
  );
  await check(
    "Notes survive portable backup replace and leave Feedback separate",
    async () => {
      const backup = await invoke("create_backup");
      const saved = (await invoke("load_project_notes"))[0];
      await invoke("save_project_note", {
        value: { ...saved, title: "Later edit" },
      });
      await invoke("restore_backup", { path: backup.path, mode: "replace" });
      assert.equal(
        (await invoke("load_project_notes"))[0].title,
        "Local Ideas Ω",
      );
      assert.equal((await invoke("load_feedback")).length, 0);
      await page.reload();
      await open();
      await expect(
        page.getByRole("button", { name: "Edit Local Ideas Ω", exact: true }),
      ).toBeVisible();
    },
  );
  await check(
    "Dark Mode and compact notes retain readable controls",
    async () => {
      await page
        .getByRole("button", { name: "Back to portraits", exact: true })
        .click();
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await open();
      const cdp = await browser.contexts()[0].newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await expect
        .poll(() =>
          page
            .locator(".note-card")
            .evaluate((element) => getComputedStyle(element).backgroundColor),
        )
        .toBe("rgb(99, 61, 78)");
      await page.screenshot({ path: "evidence/keep-notes-dark.png" });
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
    "evidence/keep-notes-native.json",
    JSON.stringify(report, null, 2),
  );
  await stop();
}
