import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const root = resolve(`test-data/feedback-${Date.now()}`),
  port = 9384;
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
const open = async () => {
  await page.getByRole("button", { name: /Feedback notes/ }).click();
  await page.getByRole("heading", { name: "Feedback", exact: true }).waitFor();
};
const save = async () => {
  await page.getByRole("button", { name: "Save now", exact: true }).click();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
};
const sample = (title, category = "ideas") => ({
  id: null,
  title,
  body: `Development detail for ${title}`,
  category,
  priority: 1,
  status: "open",
  archived: false,
  revision: 0,
});
try {
  await start(true);
  const initial = await invoke("load_catalogue");
  let firstId;
  await check(
    "Feedback opens offline with six category tabs and empty states",
    async () => {
      await open();
      await expect(page.getByRole("tab")).toHaveCount(6);
      await expect(
        page.getByRole("heading", { name: "Room for your next idea" }),
      ).toBeVisible();
      await page.getByRole("tab", { name: /Ideas/ }).focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("tab", { name: /Problems/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    },
  );
  await check(
    "Create, edit and autosave Unicode text, category, status and priority",
    async () => {
      await page.getByRole("button", { name: "+ New note" }).click();
      await page
        .getByRole("textbox", { name: "Note title" })
        .fill("Improve portrait workflow");
      await page
        .getByRole("textbox", { name: "Note content" })
        .fill("Please add keyboard shortcuts.\nKeep Ω and 中文 notes.");
      await page
        .getByLabel("Category", { exact: true })
        .selectOption("workflow");
      await page.getByLabel("Priority", { exact: true }).selectOption("3");
      await page.getByLabel("Status", { exact: true }).selectOption("planned");
      await save();
      const rows = await invoke("load_feedback");
      assert.equal(rows.length, 1);
      firstId = rows[0].id;
      assert.equal(rows[0].category, "workflow");
      assert.equal(rows[0].priority, 3);
      assert.equal(rows[0].status, "planned");
      assert.match(rows[0].body, /中文/);
    },
  );
  await check(
    "Immediate page navigation flushes the latest unsaved text",
    async () => {
      await page
        .getByRole("textbox", { name: "Note content" })
        .fill("Navigation must save my last words Ω.");
      await page.getByRole("button", { name: "← Portraits" }).click();
      await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .waitFor();
      assert.equal(
        (await invoke("load_feedback"))[0].body,
        "Navigation must save my last words Ω.",
      );
      await open();
      await page.getByRole("tab", { name: /All/ }).click();
      await page
        .getByRole("button", {
          name: "Edit Improve portrait workflow",
          exact: true,
        })
        .click();
    },
  );
  await check(
    "Invalid title preserves the saved note, blocks navigation and can be corrected",
    async () => {
      await page.getByRole("textbox", { name: "Note title" }).fill(" ");
      await page.getByRole("button", { name: "Save now" }).click();
      await expect(page.getByText(/Not saved:/)).toBeVisible();
      await page.getByRole("button", { name: "← Portraits" }).click();
      await expect(
        page.getByRole("heading", { name: "Feedback", exact: true }),
      ).toBeVisible();
      assert.equal(
        (await invoke("load_feedback"))[0].title,
        "Improve portrait workflow",
      );
      await page
        .getByRole("textbox", { name: "Note title" })
        .fill("Improve portrait workflow");
      await save();
    },
  );
  await check(
    "Duplicate, archive, unarchive and delete confirmation work",
    async () => {
      await page
        .getByRole("button", { name: "Duplicate", exact: true })
        .click();
      await expect(
        page.getByRole("textbox", { name: "Note title" }),
      ).toHaveValue("Improve portrait workflow (copy)");
      assert.equal((await invoke("load_feedback")).length, 2);
      await page.getByRole("button", { name: "Archive", exact: true }).click();
      await page.getByLabel("Archived notes").check();
      await page
        .getByRole("button", {
          name: "Edit Improve portrait workflow (copy)",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", { name: "Unarchive", exact: true })
        .click();
      await page.getByLabel("Archived notes").uncheck();
      await page
        .getByRole("button", {
          name: "Edit Improve portrait workflow (copy)",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", { name: "Delete note", exact: true })
        .click();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal((await invoke("load_feedback")).length, 2);
      await page
        .getByRole("button", { name: "Delete note", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Delete permanently", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      assert.equal((await invoke("load_feedback")).length, 1);
    },
  );
  await check(
    "Search matches note bodies and categories show scoped counts",
    async () => {
      for (const [name, category] of [
        ["Softer panel shadows", "design"],
        ["Clipboard paste issue", "problems"],
        ["Pinned feedback", "ideas"],
        ["Export release checklist", "next-release"],
        ["Quick portrait search", "ideas"],
      ])
        await invoke("save_feedback", { input: sample(name, category) });
      await page.getByRole("button", { name: "← Portraits" }).click();
      await open();
      await page
        .getByRole("searchbox", { name: "Search feedback" })
        .fill("NAVIGATION MUST");
      await expect(page.locator(".feedback-card")).toHaveCount(1);
      await page
        .getByRole("searchbox", { name: "Search feedback" })
        .fill("no matching phrase");
      await expect(
        page.getByRole("heading", { name: "No matching notes" }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await page.getByRole("tab", { name: /Ideas/ }).click();
      await expect(page.locator(".feedback-card")).toHaveCount(2);
      await expect(page.getByRole("tab", { name: /Ideas/ })).toContainText("2");
    },
  );
  await check(
    "Manual drag and keyboard move actions persist per-category order",
    async () => {
      await page.getByLabel("Sort feedback").selectOption("manual");
      let rows = page.locator(".feedback-card");
      const one = await rows.nth(0).getByRole("heading").innerText(),
        two = await rows.nth(1).getByRole("heading").innerText();
      await rows.nth(1).dragTo(rows.nth(0));
      await expect(rows.nth(0).getByRole("heading")).toHaveText(two);
      await page
        .getByRole("button", { name: `Move ${two} later`, exact: true })
        .click();
      await expect(rows.nth(0).getByRole("heading")).toHaveText(one);
      await page
        .getByRole("searchbox", { name: "Search feedback" })
        .fill("portrait");
      await expect(rows.first()).toHaveAttribute("draggable", "false");
      await page.getByRole("searchbox", { name: "Search feedback" }).fill("");
    },
  );
  await check(
    "Feedback fits minimum, reference and large desktop sizes",
    async () => {
      await page.getByRole("tab", { name: /All/ }).click();
      await page.getByLabel("Sort feedback").selectOption("updated");
      await page
        .getByRole("button", {
          name: "Edit Improve portrait workflow",
          exact: true,
        })
        .click();
      const cdp = await browser.contexts()[0].newCDPSession(page);
      for (const [width, height] of [
        [1180, 720],
        [1672, 941],
        [1920, 1080],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await page.waitForTimeout(150);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        const box = await page
          .getByRole("textbox", { name: "Note content" })
          .boundingBox();
        assert.ok(box.height > 130);
        await expect(
          page.getByRole("button", { name: "Delete note", exact: true }),
        ).toBeInViewport();
        await page.screenshot({ path: `evidence/feedback-${width}.png` });
      }
    },
  );
  await check(
    "Database failure retains the editable draft and retry succeeds",
    async () => {
      const lock = new DatabaseSync(join(root, "catalogue.sqlite3"));
      lock.exec("BEGIN IMMEDIATE");
      try {
        await page
          .getByRole("textbox", { name: "Note content" })
          .fill("Draft survives a busy database");
        await page
          .getByRole("button", { name: "Save now", exact: true })
          .click();
        await expect(page.getByText(/Not saved:/)).toBeVisible({
          timeout: 12000,
        });
        await expect(
          page.getByRole("textbox", { name: "Note content" }),
        ).toHaveValue("Draft survives a busy database");
      } finally {
        lock.exec("ROLLBACK");
        lock.close();
      }
      await save();
      assert.equal(
        (await invoke("load_feedback")).find((n) => n.id === firstId).body,
        "Draft survives a busy database",
      );
    },
  );
  const beforeRestart = await invoke("load_feedback");
  await check(
    "Native window close blocks unsaved errors and saves corrected text",
    async () => {
      const requestClose = async () => {
        const closer = spawn(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `(Get-Process -Id ${child.pid}).CloseMainWindow() | Out-Null`,
          ],
          { windowsHide: true, stdio: "ignore" },
        );
        await new Promise((resolve, reject) => {
          closer.once("error", reject);
          closer.once("exit", (code) =>
            code === 0 ? resolve() : reject(new Error(`Close failed: ${code}`)),
          );
        });
      };
      await page.getByRole("textbox", { name: "Note title" }).fill(" ");
      await requestClose();
      await expect(page.getByText(/Not saved:/)).toBeVisible();
      assert.equal(child.exitCode, null);
      await page
        .getByRole("textbox", { name: "Note title" })
        .fill("Improve portrait workflow");
      await page
        .getByRole("textbox", { name: "Note content" })
        .fill("Final words saved when closing the window");
      const exited = new Promise((resolve) => child.once("exit", resolve));
      await requestClose();
      await Promise.race([
        exited,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Window did not close")), 10000),
        ),
      ]);
      await browser.close();
      browser = null;
      await start();
      const latest = await invoke("load_feedback");
      const saved = latest.find((n) => n.id === firstId);
      assert.equal(saved.body, "Final words saved when closing the window");
      beforeRestart.splice(0, beforeRestart.length, ...latest);
    },
  );
  await stop();
  await start();
  await check(
    "Full process restart preserves notes, metadata and ordering",
    async () => {
      assert.deepEqual(await invoke("load_feedback"), beforeRestart);
      await open();
    },
  );
  await check(
    "Backup preview counts Feedback and merge preserves existing notes",
    async () => {
      const backup = await invoke("create_backup");
      assert.equal(backup.feedbackCount, beforeRestart.length);
      const removed = beforeRestart[0];
      await invoke("delete_feedback", {
        id: removed.id,
        revision: removed.revision,
      });
      const other = beforeRestart[1];
      const edited = await invoke("save_feedback", {
        input: { ...other, title: "Keep current edit during merge" },
      });
      const result = await invoke("restore_backup", {
        path: backup.path,
        mode: "merge",
      });
      assert.equal(result.feedbackAdded, 1);
      const restored = await invoke("load_feedback");
      assert.equal(restored.length, beforeRestart.length);
      assert.deepEqual(
        restored.find((n) => n.id === edited.id),
        edited,
      );
      assert.equal(
        restored.find((n) => n.id === removed.id).body,
        removed.body,
      );
      report.archive = backup.path;
    },
  );
  await check(
    "Replace restore recovers all Feedback data and safety backup includes current notes",
    async () => {
      const added = await invoke("save_feedback", {
        input: sample("Created after backup"),
      });
      const result = await invoke("restore_backup", {
        path: report.archive,
        mode: "replace",
      });
      assert.equal(result.feedbackAdded, beforeRestart.length);
      assert.equal(result.safetyBackup.feedbackCount, beforeRestart.length + 1);
      assert.deepEqual(await invoke("load_feedback"), beforeRestart);
      assert.ok(
        !(await invoke("load_feedback")).some((n) => n.id === added.id),
      );
    },
  );
  await check(
    "All original portraits, sections, tags and settings stay unchanged",
    async () => {
      assert.deepEqual(await invoke("load_catalogue"), initial);
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.errors.push(String(error.stack ?? error));
  console.error(error);
  process.exitCode = 1;
  await page
    ?.screenshot({ path: "evidence/feedback-failure.png" })
    .catch(() => undefined);
} finally {
  await stop();
  await writeFile(
    "evidence/feedback-native.json",
    JSON.stringify(report, null, 2),
  );
}
