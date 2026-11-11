import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve(`test-data/drag-insertion-${Date.now()}`);
let port = 9474;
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

const card = (id) =>
  page.locator(`[data-portrait-id="${id}"]`).filter({ visible: true }).first();
const grid = (section) =>
  page.locator(`.section[data-section-id="${section}"] .virtual-grid`);
const ordered = async (section) =>
  (await snapshot()).portraits
    .filter((p) => p.sectionId === section)
    .map((p) => p.id);
async function start(id) {
  await card(id).evaluate((el) => {
    window.__testDragTransfer = new DataTransfer();
    el.dispatchEvent(
      new DragEvent("dragstart", {
        bubbles: true,
        cancelable: true,
        dataTransfer: window.__testDragTransfer,
      }),
    );
  });
  await expect(card(id)).toHaveAttribute("data-drag-source", "true");
}
async function point(list, index) {
  return list.evaluate((el, index) => {
    const row = el.querySelector(".virtual-row,.tag-people-row"),
      card = row.querySelector(".portrait");
    const columns =
      Number(el.dataset.columns) ||
      getComputedStyle(row).gridTemplateColumns.split(" ").length;
    const width = Number(el.dataset.cardWidth) || card.offsetWidth;
    const rowHeight =
      Number(el.dataset.rowHeight) ||
      Number(el.style.height.replace("px", "")) /
        Math.ceil(el.querySelectorAll(".portrait").length / columns);
    const gap = parseFloat(getComputedStyle(row).columnGap);
    const r = el.getBoundingClientRect(),
      scale = r.width / el.offsetWidth;
    return {
      x: r.left + ((index % columns) * (width + gap) - gap / 2) * scale,
      y: r.top + (Math.floor(index / columns) * rowHeight + 20) * scale,
      columns,
      width,
      gap,
      scale,
    };
  }, index);
}
async function event(list, type, p) {
  await list.evaluate(
    (el, { type, p }) =>
      el.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: p.x,
          clientY: p.y,
          dataTransfer: window.__testDragTransfer,
        }),
      ),
    { type, p },
  );
}
async function end() {
  await page.evaluate(() =>
    window.dispatchEvent(
      new DragEvent("dragend", {
        bubbles: true,
        dataTransfer: window.__testDragTransfer,
      }),
    ),
  );
  await expect(page.locator(".portrait-insertion-marker")).toHaveCount(0);
  await expect(page.locator("[data-drag-source]")).toHaveCount(0);
}
async function hover(section, index) {
  const list = grid(section),
    p = await point(list, index);
  await event(list, "dragover", p);
  await expect(list.locator(".portrait-insertion-marker")).toHaveCount(1);
  return { list, p };
}
async function shift(id) {
  return card(id).evaluate(
    (el) => parseFloat(getComputedStyle(el).translate) || 0,
  );
}
try {
  await mkdir(root, { recursive: true });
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
  await invoke("save_settings", {
    sections: [],
    values: {
      portrait_size: 72,
      portrait_columns_blush: 5,
      portrait_columns_powder: 5,
      portrait_columns_cream: 5,
    },
  });
  for (const p of seeded.portraits
    .filter((p) => p.sectionId === "blush")
    .slice(0, 5))
    await invoke("save_portrait_image_bytes", {
      input: {
        id: p.id,
        sectionId: p.sectionId,
        displayName: p.displayName,
        notes: p.notes,
        linkedFolderPath: p.linkedFolderPath,
      },
      bytes: Array.from(await readFile("demo/portraits/001.jpg")),
    });
  await page.reload();
  await page.locator(".catalogue").waitFor();
  const original = await snapshot();
  let ids = await ordered("blush");
  await check(
    "Hover slides only the two neighbours apart without changing permanent order",
    async () => {
      await start(ids[0]);
      const { list, p } = await hover("blush", 3);
      await expect.poll(() => shift(ids[2])).toBeLessThan(-3);
      await expect.poll(() => shift(ids[3])).toBeGreaterThan(3);
      assert.equal(await shift(ids[1]), 0);
      assert.deepEqual(await ordered("blush"), ids);
      for (let i = 0; i < 8; i++) await event(list, "dragover", p);
      assert.deepEqual(await ordered("blush"), ids);
      await page.screenshot({ path: "evidence/drag-insertion-preview.png" });
      await end();
    },
  );
  await check(
    "Real mouse dragging opens the same gap and dropping writes the correct order",
    async () => {
      const box = await card(ids[0]).boundingBox();
      const p = await point(grid("blush"), 3);
      await page.mouse.move(box.x + box.width / 2, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 12, box.y + 22, {
        steps: 4,
      });
      await page.mouse.move(p.x, p.y, { steps: 8 });
      await page.mouse.move(p.x, p.y);
      await expect(
        grid("blush").locator(".portrait-insertion-marker"),
      ).toHaveCount(1);
      assert.deepEqual(await ordered("blush"), ids);
      await page.mouse.up();
      await expect
        .poll(() => ordered("blush"))
        .toEqual([ids[1], ids[2], ids[0], ...ids.slice(3)]);
      await invoke("move_portrait", {
        id: ids[0],
        sectionId: "blush",
        beforeId: ids[1],
      });
      await page.reload();
      await page.locator(".catalogue").waitFor();
      assert.deepEqual(await ordered("blush"), ids);
    },
  );
  await check(
    "Escape, drag end and leaving the canvas restore the previews without a write",
    async () => {
      for (const cancel of [
        async () => page.keyboard.press("Escape"),
        async () => end(),
        async () => event(grid("blush"), "dragleave", { x: 0, y: 0 }),
      ]) {
        await start(ids[0]);
        await hover("blush", 3);
        await cancel();
        await expect(page.locator(".portrait-insertion-marker")).toHaveCount(0);
        await end();
      }
      assert.deepEqual(await ordered("blush"), ids);
    },
  );
  await check(
    "Drop commits at the displayed insertion point and survives reload",
    async () => {
      await start(ids[0]);
      const { list, p } = await hover("blush", 3);
      await event(list, "drop", p);
      await end();
      const expected = [ids[1], ids[2], ids[0], ...ids.slice(3)];
      await expect.poll(() => ordered("blush")).toEqual(expected);
      await page.reload();
      await page.locator(".catalogue").waitFor();
      assert.deepEqual(await ordered("blush"), expected);
      ids = expected;
    },
  );
  await check(
    "Self and immediately adjacent no-op slots do not create a gap or change order",
    async () => {
      await start(ids[0]);
      for (const index of [0, 1]) {
        const p = await point(grid("blush"), index);
        await event(grid("blush"), "dragover", p);
        await expect(page.locator(".portrait-insertion-marker")).toHaveCount(0);
      }
      await end();
      assert.deepEqual(await ordered("blush"), ids);
    },
  );
  await check(
    "Wrapped rows and a row-end insertion produce the matching stable target",
    async () => {
      await start(ids[0]);
      await hover("blush", 7);
      await expect.poll(() => shift(ids[6])).toBeLessThan(-3);
      await expect.poll(() => shift(ids[7])).toBeGreaterThan(3);
      await end();
      await start(ids[0]);
      await hover("blush", 5);
      await end();
      assert.deepEqual(await ordered("blush"), ids);
    },
  );
  await check(
    "Dark theme and scaled canvas preserve hit testing and allow cross-category drops",
    async () => {
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await invoke("save_settings", {
        sections: [],
        values: { portrait_size: 144 },
      });
      await page.reload();
      await page.locator(".catalogue").waitFor();
      await page
        .getByRole("button", { name: "Reset view", exact: true })
        .click();
      const dest = await ordered("powder");
      await start(ids[0]);
      const { list, p } = await hover("powder", 2);
      await event(list, "drop", p);
      await end();
      await expect
        .poll(() => ordered("powder"))
        .toEqual([...dest.slice(0, 2), ids[0], ...dest.slice(2)]);
      ids = await ordered("blush");
    },
  );
  await check(
    "Reduced-motion preference removes the sliding transition",
    async () => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.ok(
        (await css(".portrait[data-insertion-animated]", "transition-duration"))
          .split(",")
          .every((d) => parseFloat(d) <= 0.001),
      );
      await page.emulateMedia({ reducedMotion: "no-preference" });
    },
  );
  await check(
    "Search, selection mode and the Zoom tool continue to disable reordering",
    async () => {
      await page
        .getByRole("textbox", { name: "Search portraits", exact: true })
        .fill("Portrait");
      await expect(card(ids[0])).toHaveAttribute("draggable", "false");
      await page
        .getByRole("textbox", { name: "Search portraits", exact: true })
        .fill("");
      await page
        .getByRole("button", { name: "Select portraits", exact: true })
        .click();
      await expect(card(ids[0])).toHaveAttribute("draggable", "false");
      await page
        .getByRole("button", { name: "Select portraits", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
      await expect(card(ids[0])).toHaveAttribute("draggable", "false");
      await page
        .getByRole("button", { name: "Zoom tool", exact: true })
        .click();
    },
  );
  await check(
    "Manual collection order animates and commits within the collection only",
    async () => {
      const selected = (await snapshot()).portraits.slice(0, 8);
      const tagId = await invoke("save_tag", {
        input: {
          id: null,
          name: "Insertion test",
          description: "",
          themeId: "minimal",
          overrides: { columns: 4 },
          pinned: false,
        },
      });
      await invoke("assign_tags", {
        portraitIds: selected.map((p) => p.id),
        tagIds: [tagId],
        mode: "add",
      });
      await page.reload();
      await page.locator(".catalogue").waitFor();
      const mainBefore = (await snapshot()).portraits.map((p) => [
        p.id,
        p.sectionId,
        p.sortOrder,
      ]);
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Enter Insertion test", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Sort", exact: true })
        .selectOption("manual");
      const list = page.locator(".tag-people-grid");
      const tagIds = await list
        .locator("[data-portrait-id]")
        .evaluateAll((es) => es.map((el) => el.dataset.portraitId));
      assert.ok(tagIds.length >= 4);
      await start(tagIds[0]);
      const p = await point(list, 3);
      await event(list, "dragover", p);
      await expect(list.locator(".portrait-insertion-marker")).toHaveCount(1);
      assert.deepEqual(
        (await snapshot()).portraits.map((p) => [
          p.id,
          p.sectionId,
          p.sortOrder,
        ]),
        mainBefore,
      );
      await event(list, "drop", p);
      await end();
      await expect
        .poll(async () => {
          const tags = await invoke("load_tags");
          return tags.memberships
            .filter((m) => m.tagId === tagId)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((m) => m.portraitId);
        })
        .toEqual([tagIds[1], tagIds[2], tagIds[0], ...tagIds.slice(3)]);
      assert.deepEqual(
        (await snapshot()).portraits.map((p) => [
          p.id,
          p.sectionId,
          p.sortOrder,
        ]),
        mainBefore,
      );
    },
  );
  const after = await snapshot();
  assert.deepEqual(
    after.portraits
      .map((p) => [
        p.id,
        p.displayName,
        p.thumbnailPath,
        p.linkedFolderPath,
        p.notes,
      ])
      .sort(),
    original.portraits
      .map((p) => [
        p.id,
        p.displayName,
        p.thumbnailPath,
        p.linkedFolderPath,
        p.notes,
      ])
      .sort(),
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  process.exitCode = 1;
  await page
    ?.screenshot({ path: "evidence/drag-insertion-failure.png" })
    .catch(() => {});
  console.error(e);
} finally {
  await stop();
  await writeFile(
    "evidence/drag-insertion-native.json",
    JSON.stringify(report, null, 2),
  );
}
