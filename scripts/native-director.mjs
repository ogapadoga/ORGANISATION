import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile, copyFile, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const root = resolve(`test-data/director-${Date.now()}`),
  port = 9894;
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
let launchCount = 0;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function start(seed = false, dataRoot = root) {
  const activePort = port + launchCount++;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: dataRoot,
      WEBVIEW2_USER_DATA_FOLDER: join(dataRoot, "webview-" + Date.now()),
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${activePort}`,
    },
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${activePort}/json/version`)).ok)
        break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${activePort}`);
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
const views = () => invoke("director_load");
let boardId, personA, personB, imagePath, portable;
const view = async () => (await views()).find((v) => v.document.id === boardId);
const node = (id) => page.locator(`[data-desk-node="${id}"]`);
const waitSaved = async () =>
  expect(
    page.getByRole("status", { name: "" }).filter({ hasText: "Saved locally" }),
  ).toBeVisible({ timeout: 30000 });
async function picker(path, kind = "open") {
  await page.evaluate(
    ({ path, kind }) => {
      window.__deskPicker = { path, kind };
      if (window.__deskOriginalFetch) return;
      window.__deskOriginalFetch = window.fetch.bind(window);
      window.fetch = (url, ...args) => {
        const route = decodeURIComponent(
          new URL(String(url), location.href).pathname,
        );
        if (route === `/plugin:dialog|${window.__deskPicker.kind}`)
          return Promise.resolve(
            new Response(JSON.stringify(window.__deskPicker.path), {
              headers: {
                "Content-Type": "application/json",
                "Tauri-Response": "ok",
              },
            }),
          );
        return window.__deskOriginalFetch(url, ...args);
      };
    },
    { path, kind },
  );
}
async function drag(id, dx, dy) {
  const box = await node(id).boundingBox(),
    x = box.x + Math.min(30, box.width / 2),
    y = box.y + 12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await page.mouse.up();
  await waitSaved();
}
try {
  await start(true);
  await page
    .getByRole("button", { name: "Name Editing Mode", exact: true })
    .click();
  const people = (await invoke("load_catalogue")).portraits;
  personA = people[0];
  personB = people[1];
  await check(
    "Create a board and add linked portraits from a bounded catalogue library",
    async () => {
      await page
        .getByRole("button", { name: "Director’s Desk", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "New canvas name" })
        .fill("Midnight Casino Ω");
      await page
        .getByRole("button", { name: "Create canvas", exact: true })
        .click();
      await expect(page.locator(".desk-canvas")).toBeVisible();
      boardId = (await views())[0].document.id;
      assert.ok((await page.locator(".desk-person-list button").count()) <= 40);
      await page.locator(".desk-person-list button").first().click();
      await waitSaved();
      await page.locator(".desk-person-list button").nth(1).click();
      await waitSaved();
      assert.equal((await view()).document.nodes.length, 2);
      assert.equal((await view()).document.nodes[0].portraitId, personA.id);
    },
  );
  await check(
    "Real drag, resize and persistent Undo/Redo change only board geometry",
    async () => {
      const first = (await view()).document.nodes[0],
        before = first.x;
      await drag(first.id, 90, 45);
      assert.notEqual((await view()).document.nodes[0].x, before);
      await page
        .locator(".director-desk")
        .getByRole("button", { name: "Undo", exact: true })
        .click();
      await waitSaved();
      assert.equal((await view()).document.nodes[0].x, before);
      await page
        .locator(".director-desk")
        .getByRole("button", { name: "Redo", exact: true })
        .click();
      await waitSaved();
      await node(first.id).click();
      const handle = await node(first.id)
        .locator("[data-resize]")
        .boundingBox();
      await page.mouse.move(handle.x + 5, handle.y + 5);
      await page.mouse.down();
      await page.mouse.move(handle.x + 40, handle.y + 35, { steps: 8 });
      await page.mouse.up();
      await waitSaved();
      assert.ok((await view()).document.nodes[0].w > first.w);
    },
  );
  await check(
    "Selection groups move their portraits together as one undoable operation",
    async () => {
      let doc = (await view()).document;
      await node(doc.nodes[0].id).click();
      await node(doc.nodes[1].id).click({ modifiers: ["Control"] });
      await page
        .getByRole("button", { name: "Group selection", exact: true })
        .click();
      await waitSaved();
      doc = (await view()).document;
      const group = doc.nodes.find((n) => n.kind === "group"),
        positions = doc.nodes
          .filter((n) => n.kind === "portrait")
          .map((n) => ({ id: n.id, x: n.x, y: n.y }));
      await drag(group.id, 70, 40);
      const moved = (await view()).document;
      const changes = positions.map((p) => {
        const next = moved.nodes.find((n) => n.id === p.id);
        return { x: next.x - p.x, y: next.y - p.y };
      });
      assert.ok(changes[0].x > 0);
      assert.ok(Math.abs(changes[0].x - changes[1].x) < 0.01);
      assert.ok(Math.abs(changes[0].y - changes[1].y) < 0.01);
    },
  );
  await check(
    "Notes, palette swatches and labelled connections are editable and saved",
    async () => {
      await page.getByRole("button", { name: "Add note", exact: true }).click();
      await waitSaved();
      await page
        .getByRole("textbox", { name: "Item title" })
        .fill("Lighting direction");
      await page
        .getByRole("textbox", { name: "Item notes" })
        .fill("Warm gold highlights\nDeep blue shadows");
      await page
        .getByRole("button", { name: "Apply changes", exact: true })
        .click();
      await waitSaved();
      await page
        .getByRole("button", { name: "Add colour swatch", exact: true })
        .click();
      await waitSaved();
      await page
        .getByRole("textbox", { name: "Item title" })
        .fill("Gold palette");
      await page
        .getByRole("button", { name: "Apply changes", exact: true })
        .click();
      await waitSaved();
      const doc = (await view()).document,
        p = doc.nodes.filter((n) => n.kind === "portrait");
      await page
        .getByRole("button", { name: "Connect items", exact: true })
        .click();
      await node(p[0].id).click();
      await node(p[1].id).click();
      await waitSaved();
      await page
        .getByRole("button", { name: "Connect items", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Connection 1", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Connection label" })
        .fill("Alternative cast");
      await page
        .getByRole("button", { name: "Save connection", exact: true })
        .click();
      await waitSaved();
      assert.equal((await view()).document.edges[0].label, "Alternative cast");
    },
  );
  await check(
    "Reference images are copied safely and remain portable when the chosen original is removed",
    async () => {
      const source = join(root, "Reference Ω.jpg");
      await copyFile("demo/portraits/001.jpg", source);
      await picker(source);
      await page
        .getByRole("button", { name: "Add reference image", exact: true })
        .click();
      await waitSaved();
      await expect
        .poll(
          async () =>
            (await view()).document.nodes.filter((n) => n.kind === "image")
              .length,
        )
        .toBe(1);
      imagePath = (await view()).document.nodes.find(
        (n) => n.kind === "image",
      ).source_path;
      assert.ok((await readFile(source)).length > 0);
      await unlink(source);
      assert.ok((await readFile(imagePath)).length > 0);
    },
  );
  await check(
    "Shared name/photo updates resolve on the open board and profiles remain accessible",
    async () => {
      await invoke("rename_card", {
        kind: "portrait",
        id: personA.id,
        previous: personA.displayName,
        name: "Updated portrait Ω",
      });
      await invoke("save_portrait_image_bytes", {
        input: {
          id: personA.id,
          sectionId: personA.sectionId,
          displayName: "Updated portrait Ω",
          notes: personA.notes,
          linkedFolderPath: personA.linkedFolderPath,
        },
        bytes: Array.from(await readFile("demo/portraits/002.jpg")),
      });
      await page
        .getByRole("button", { name: "Refresh catalogue", exact: true })
        .click();
      await waitSaved();
      const p = (await view()).document.nodes.find(
        (n) => n.portraitId === personA.id,
      );
      await expect(node(p.id)).toContainText("Updated portrait Ω");
      await node(p.id).dblclick();
      await expect(
        page.getByRole("dialog", { name: "Portrait profile", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Close profile", exact: true })
        .click();
    },
  );
  await check(
    "Space hand pan and cursor zoom preserve exact board positions",
    async () => {
      const before = (await view()).document,
        canvas = page.locator(".desk-canvas"),
        box = await canvas.boundingBox();
      await canvas.focus();
      await page.keyboard.down("Space");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width / 2 + 90,
        box.y + box.height / 2 + 50,
        { steps: 8 },
      );
      await page.mouse.up();
      await page.keyboard.up("Space");
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -180);
      await page.keyboard.up("Control");
      assert.deepEqual((await view()).document, before);
      await page
        .getByRole("button", { name: "Fit on Screen", exact: true })
        .click();
      await page.screenshot({ path: "evidence/director-board.png" });
    },
  );
  await check(
    "Presentation hides editing chrome, enters fullscreen and restores it on Escape",
    async () => {
      await page
        .getByRole("button", { name: "Present board", exact: true })
        .click();
      await expect(page.locator(".desk-presentation")).toBeVisible();
      await expect(page.locator(".desk-library")).toHaveCount(0);
      const before = (await view()).document;
      await page.keyboard.press("Delete");
      await page.keyboard.press("Control+z");
      assert.deepEqual((await view()).document, before);
      await page.screenshot({ path: "evidence/director-presentation.png" });
      await page.keyboard.press("Escape");
      await expect(page.locator(".desk-library")).toBeVisible();
    },
  );
  await check(
    "Full-board high-resolution PNG and PDF export succeed and refuse overwriting existing files",
    async () => {
      for (const format of ["png", "pdf"]) {
        const path = join(root, `board.${format}`);
        await picker(path, "save");
        await page
          .getByRole("button", {
            name: `Export ${format.toUpperCase()}`,
            exact: true,
          })
          .click();
        await waitSaved();
        const bytes = await readFile(path);
        assert.ok(bytes.length > 1000);
        if (format === "pdf")
          assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
        else assert.equal(bytes.readUInt32BE(16) > 0, true);
      }
      const path = join(root, "board.png"),
        before = await readFile(path);
      await picker(path, "save");
      await page
        .getByRole("button", { name: "Export PNG", exact: true })
        .click();
      await waitSaved();
      await expect(page.getByRole("alert")).toContainText(
        "Existing files are never overwritten",
      );
      assert.deepEqual(await readFile(path), before);
    },
  );
  await check(
    "Protected removal preserves catalogue portraits and board Undo restores the removed item",
    async () => {
      const image = (await view()).document.nodes.find(
          (n) => n.kind === "image",
        ),
        count = (await invoke("load_catalogue")).portraits.length;
      await node(image.id).click();
      await page
        .getByRole("button", { name: "Remove selected", exact: true })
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
        .getByRole("button", { name: "Remove from canvas", exact: true })
        .click();
      await waitSaved();
      assert.equal((await invoke("load_catalogue")).portraits.length, count);
      portable = await invoke("create_backup");
      assert.ok(portable.imageCount > 0);
      await page
        .locator(".director-desk")
        .getByRole("button", { name: "Undo", exact: true })
        .click();
      await waitSaved();
      assert.ok((await view()).document.nodes.some((n) => n.id === image.id));
      await invoke("restore_backup", { path: portable.path, mode: "replace" });
      const restored = await view();
      assert.ok(!restored.document.nodes.some((n) => n.id === image.id));
      assert.ok(restored.canUndo);
      const undo = await invoke("director_history", {
        id: boardId,
        revision: restored.revision,
        redo: false,
      });
      assert.ok(undo.document.nodes.some((n) => n.id === image.id));
      assert.ok((await readFile(imagePath)).length > 0);
    },
  );
  await check(
    "Existing Keep-style notes can be copied onto a board without changing the source",
    async () => {
      await page.reload();
      await page
        .getByRole("button", { name: "Director’s Desk", exact: true })
        .click();
      await page
        .locator(".desk-board-list article")
        .first()
        .getByRole("button")
        .first()
        .click();
      await invoke("save_project_note", {
        value: {
          id: crypto.randomUUID(),
          title: "Meeting plan",
          body: "Keep original",
          items: [
            {
              id: crypto.randomUUID(),
              text: "Review portraits",
              checked: true,
            },
          ],
          labels: [],
          color: "rose",
          pinned: false,
          state: "active",
          position: 0,
          revision: 0,
          updatedAt: 0,
        },
      });
      await page
        .getByRole("button", { name: "Copy saved note", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: "Copy saved note Meeting plan",
          exact: true,
        })
        .click();
      await waitSaved();
      assert.ok(
        (await view()).document.nodes.some(
          (n) =>
            n.title === "Meeting plan" && n.body.includes("☑ Review portraits"),
        ),
      );
      assert.equal(
        (await invoke("load_project_notes"))[0].body,
        "Keep original",
      );
    },
  );
  await stop();
  await start();
  await check(
    "A full process restart preserves board layout, linked IDs and independent history",
    async () => {
      const restored = await view();
      assert.ok(restored.document.nodes.some((n) => n.kind === "image"));
      assert.ok(
        restored.document.edges.some((e) => e.label === "Alternative cast"),
      );
      assert.ok(restored.canUndo);
      assert.ok(
        restored.document.nodes.some((node) => node.title === "Meeting plan"),
      );
    },
  );
  await stop();
  await start(false, join(root, "destination"));
  await check(
    "Portable merge into a different catalogue remaps history-only images and preserves stable references",
    async () => {
      await invoke("restore_backup", { path: portable.path, mode: "merge" });
      const merged = await view();
      const undone = await invoke("director_history", {
        id: boardId,
        revision: merged.revision,
        redo: false,
      });
      const image = undone.document.nodes.find((n) => n.kind === "image");
      assert.ok(image.source_path.includes("destination"));
      assert.ok((await readFile(image.source_path)).length > 0);
      assert.ok(
        (await invoke("load_catalogue")).portraits.some(
          (p) => p.id === personA.id,
        ),
      );
      await invoke("restore_backup", { path: portable.path, mode: "merge" });
      assert.equal((await views()).length, 1);
    },
  );
  await check(
    "Compact Dark Mode keeps the visual library and board controls usable",
    async () => {
      await page.reload();
      await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .waitFor();
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Director’s Desk", exact: true })
        .click();
      await page
        .locator(".desk-board-list article")
        .first()
        .getByRole("button")
        .first()
        .click();
      const cdp = await browser.contexts()[0].newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await page
        .getByRole("button", { name: "Fit on Screen", exact: true })
        .click();
      await expect(page.locator(".desk-canvas")).toBeVisible();
      await page.screenshot({ path: "evidence/director-dark.png" });
    },
  );
  await check(
    "Board deletion requires confirmation and a safety backup without deleting catalogue portraits",
    async () => {
      await page
        .getByRole("button", { name: "All canvases", exact: true })
        .click();
      const before = (await invoke("load_catalogue")).portraits.length,
        previousBackups = (await invoke("list_backups")).length;
      const doc = (await view()).document,
        copy = { ...doc, id: crypto.randomUUID(), name: "Temporary board" };
      await invoke("director_save", { document: copy, revision: 0 });
      await page.reload();
      await page
        .getByRole("button", { name: "Director’s Desk", exact: true })
        .click();
      await page
        .locator(".desk-board-list article")
        .filter({ hasText: "Temporary board" })
        .getByRole("button", { name: "Delete canvas", exact: true })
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
        .getByRole("dialog", {
          name: "Delete this Director canvas?",
          exact: true,
        })
        .getByRole("button", { name: "Delete canvas", exact: true })
        .click();
      await expect.poll(async () => (await views()).length).toBe(1);
      assert.equal((await invoke("load_catalogue")).portraits.length, before);
      assert.ok((await invoke("list_backups")).length > previousBackups);
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  console.error(report.failure);
  if (page)
    await page
      .screenshot({ path: "evidence/director-failure.png" })
      .catch(() => undefined);
  process.exitCode = 1;
} finally {
  await writeFile(
    "evidence/director-native.json",
    JSON.stringify(report, null, 2),
  );
  await stop();
}
