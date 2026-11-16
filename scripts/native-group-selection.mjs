import { chromium, expect } from "@playwright/test";
import { unlockDeleteWord } from "./delete-word-helper.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(`test-data/group-selection-${Date.now()}`);
const port = 9687;
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const snapshot = () => invoke("load_catalogue");
const reload = async () => {
  await page.reload();
  await page.locator(".catalogue").waitFor();
};
async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}
const card = (id) =>
  page.locator(`[data-portrait-id="${id}"]`).filter({ visible: true }).first();
const grid = (section) =>
  page.locator(`.section[data-section-id="${section}"] .virtual-grid`);
const selected = () =>
  page.locator('.catalogue .portrait[aria-selected="true"]');
const bar = () =>
  page.getByRole("region", { name: "Selected portraits", exact: true });
const ordered = async (section) =>
  (await snapshot()).portraits
    .filter((p) => p.sectionId === section)
    .map((p) => p.id);
const done = async () => {
  if (await bar().isVisible())
    await bar().getByRole("button", { name: "Done", exact: true }).click();
};
async function box(first, last, modifier) {
  const a = await card(first).boundingBox(),
    b = await card(last).boundingBox();
  if (modifier) await page.keyboard.down(modifier);
  await page.mouse.move(a.x - 4, a.y - 4);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 2, b.y + b.height - 2, { steps: 12 });
  await page.mouse.up();
  if (modifier) await page.keyboard.up(modifier);
}
async function slot(list, index) {
  return list.evaluate((el, index) => {
    const row = el.querySelector(".virtual-row,.tag-people-row"),
      card = row.querySelector(".portrait");
    const columns =
      Number(el.dataset.columns) ||
      getComputedStyle(row).gridTemplateColumns.split(" ").length;
    const width = Number(el.dataset.cardWidth) || card.offsetWidth;
    const height =
      Number(el.dataset.rowHeight) ||
      parseFloat(el.style.height) /
        Math.ceil(el.querySelectorAll(".portrait").length / columns);
    const gap = parseFloat(getComputedStyle(row).columnGap),
      r = el.getBoundingClientRect(),
      scale = r.width / el.offsetWidth;
    return {
      x: r.left + ((index % columns) * (width + gap) - gap / 2) * scale,
      y: r.top + (Math.floor(index / columns) * height + 20) * scale,
    };
  }, index);
}
async function drag(id, list, index) {
  const a = await card(id).boundingBox(),
    p = await slot(list, index);
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + 22, { steps: 4 });
  await page.mouse.move(p.x, p.y, { steps: 8 });
  await page.mouse.move(p.x, p.y);
  await expect(list.locator(".portrait-insertion-marker")).toHaveCount(1);
  await page.mouse.up();
}
try {
  await mkdir(root, { recursive: true });
  const env = { ...process.env };
  delete env.ORGANISATION_SEED;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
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
  await invoke("save_settings", {
    sections: [],
    values: {
      portrait_size: 72,
      portrait_columns_blush: 5,
      portrait_columns_powder: 5,
      portrait_columns_cream: 5,
      navigator_visible: false,
    },
  });
  let seeded = await snapshot();
  const first = seeded.portraits.find((p) => p.sectionId === "blush");
  const folder = join(root, "User folders Ω");
  await mkdir(folder);
  await writeFile(join(folder, "KEEP.txt"), "preserved");
  await invoke("save_portrait_image_bytes", {
    input: {
      id: first.id,
      sectionId: first.sectionId,
      displayName: first.displayName,
      notes: first.notes,
      linkedFolderPath: folder,
    },
    bytes: Array.from(await readFile("demo/portraits/001.jpg")),
  });
  const tagId = await invoke("save_tag", {
    input: {
      id: null,
      name: "Group test",
      description: "",
      themeId: "lunar",
      overrides: {},
      pinned: false,
    },
  });
  const ids = await ordered("blush");
  await invoke("assign_tags", {
    portraitIds: ids.slice(0, 10),
    tagIds: [tagId],
    mode: "add",
  });
  await reload();
  const initial = await snapshot();
  await check(
    "Single portrait deletion requires the exact word, then a separate confirmation, and cancellation resets the check",
    async () => {
      const open = async () => {
        await card(ids[0]).click({
          button: "right",
          position: { x: 10, y: 15 },
        });
        await page
          .getByRole("menuitem", { name: "Delete card", exact: true })
          .click();
      };
      await open();
      const gate = page.getByRole("dialog", {
        name: "Type Delete to continue",
        exact: true,
      });
      const field = gate.getByLabel("Type Delete", { exact: true });
      for (const value of ["", "delete", "DELETE", "Delete ", "wrong"]) {
        await field.fill(value);
        await expect(
          gate.getByRole("button", { name: "Continue to confirmation" }),
        ).toBeDisabled();
        await gate.locator("form").evaluate((el) => el.requestSubmit());
        await expect(gate).toBeVisible();
        assert.equal((await snapshot()).portraits.length, 1000);
      }
      await gate.getByRole("button", { name: "Cancel", exact: true }).click();
      await open();
      await expect(field).toHaveValue("");
      await unlockDeleteWord(page);
      const final = page.getByRole("dialog", {
        name: "Delete portrait card?",
        exact: true,
      });
      await expect(final).toContainText(first.displayName);
      assert.equal((await snapshot()).portraits.length, 1000);
      await page.screenshot({ path: "evidence/delete-word-final.png" });
      await final.getByRole("button", { name: "Cancel", exact: true }).click();
      await open();
      await expect(field).toHaveValue("");
      await page.screenshot({ path: "evidence/delete-word-prompt.png" });
      await unlockDeleteWord(page);
      await final
        .getByRole("button", { name: "Delete card", exact: true })
        .click();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(999);
      await page.keyboard.press("Control+z");
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(1000);
      assert.equal(
        await readFile(join(folder, "KEEP.txt"), "utf8"),
        "preserved",
      );
    },
  );
  await check(
    "Empty-canvas mouse marquee activates selection without a mode switch",
    async () => {
      await box(ids[0], ids[1]);
      await expect(bar()).toContainText("2 selected");
      await expect(selected()).toHaveCount(2);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.screenshot({ path: "evidence/group-selection-gallery.png" });
    },
  );
  await check(
    "Real mouse group drag reorders the entire selection as one undoable block",
    async () => {
      await drag(ids[0], grid("blush"), 3);
      await expect
        .poll(() => ordered("blush"))
        .toEqual([ids[2], ids[0], ids[1], ...ids.slice(3)]);
      await page.keyboard.press("Control+z");
      await expect.poll(() => ordered("blush")).toEqual(ids);
    },
  );
  await check(
    "Group drops across categories preserve selection order, links and images",
    async () => {
      const powder = await ordered("powder");
      await drag(ids[0], grid("powder"), 2);
      await expect
        .poll(() => ordered("powder"))
        .toEqual([...powder.slice(0, 2), ids[0], ids[1], ...powder.slice(2)]);
      const after = (await snapshot()).portraits.find((p) => p.id === first.id);
      assert.equal(after.linkedFolderPath, folder);
      assert.equal(
        after.thumbnailPath,
        initial.portraits.find((p) => p.id === first.id).thumbnailPath,
      );
      await page.keyboard.press("Control+z");
      await expect.poll(() => ordered("blush")).toEqual(ids);
    },
  );
  await check(
    "Ctrl-click adds a portrait; cursor menu deletes only the frozen selection after confirmation",
    async () => {
      await card(ids[2]).click({ modifiers: ["Control"] });
      await expect(bar()).toContainText("3 selected");
      const r = await card(ids[0]).boundingBox();
      await card(ids[0]).click({ button: "right", position: { x: 10, y: 15 } });
      const menu = page.getByRole("menu");
      const m = await menu.boundingBox();
      assert.ok(
        Math.abs(m.x - (r.x + 10)) < 20 && Math.abs(m.y - (r.y + 15)) < 20,
      );
      await page
        .getByRole("menuitem", {
          name: "Delete 3 selected portraits…",
          exact: true,
        })
        .click();
      let dialog = page.getByRole("dialog", {
        name: "Delete 3 selected portraits?",
        exact: true,
      });
      await unlockDeleteWord(page);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal((await snapshot()).portraits.length, 1000);
      await bar()
        .getByRole("button", { name: "Delete selected", exact: true })
        .click();
      await unlockDeleteWord(page);
      await dialog
        .getByRole("button", { name: "Confirm", exact: true })
        .click();
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(997);
      assert.equal(
        await readFile(join(folder, "KEEP.txt"), "utf8"),
        "preserved",
      );
      assert.ok(
        (await snapshot()).workspace.trash.some(
          (t) => t.displayName === first.displayName,
        ),
      );
      await page.keyboard.press("Control+z");
      await expect
        .poll(async () => (await snapshot()).portraits.length)
        .toBe(1000);
      await done();
    },
  );
  await check(
    "Action-bar category moves and Delete key work; typing fields remain protected",
    async () => {
      await box(ids[0], ids[1]);
      await bar().getByRole("combobox").selectOption("cream");
      await bar()
        .getByRole("button", { name: "Move selected", exact: true })
        .click();
      await expect
        .poll(async () => (await ordered("cream")).slice(-2))
        .toEqual(ids.slice(0, 2));
      await page.keyboard.press("Control+z");
      await expect.poll(() => ordered("blush")).toEqual(ids);
      const search = page.getByRole("textbox", {
        name: "Search portraits",
        exact: true,
      });
      await search.focus();
      await page.keyboard.press("Delete");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.locator(".catalogue").focus();
      await page.keyboard.press("Delete");
      await unlockDeleteWord(page);
      await expect(
        page.getByRole("dialog", {
          name: "Delete 2 selected portraits?",
          exact: true,
        }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await done();
    },
  );
  await check(
    "Space hand panning does not start a selection box or change selected IDs",
    async () => {
      await box(ids[0], ids[1]);
      const canvas = page.locator(".catalogue");
      const r = await canvas.boundingBox();
      const before = await canvas.evaluate((el) => el.scrollLeft);
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      await page.keyboard.down("Space");
      await page.mouse.down();
      await page.mouse.move(r.x + r.width / 2 - 80, r.y + r.height / 2 - 60, {
        steps: 8,
      });
      await page.mouse.up();
      await page.keyboard.up("Space");
      await expect(page.locator(".roster-selection-box")).toHaveCount(0);
      await expect(bar()).toContainText("2 selected");
      assert.notEqual(await canvas.evaluate((el) => el.scrollLeft), before);
      await reload();
    },
  );
  await check(
    "Marquee selection follows Ctrl-wheel canvas zoom without changing the group",
    async () => {
      const canvas = page.locator(".catalogue");
      const before = Number(await canvas.getAttribute("data-zoom-scale"));
      const a = await card(ids[0]).boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -160);
      await page.keyboard.up("Control");
      await expect
        .poll(async () => Number(await canvas.getAttribute("data-zoom-scale")))
        .toBeGreaterThan(before);
      await box(ids[0], ids[1]);
      await expect(bar()).toContainText("2 selected");
      await done();
      await invoke("save_settings", {
        sections: [],
        values: { portrait_size: 72 },
      });
      await reload();
    },
  );
  await check(
    "Edge scrolling selects virtual unmounted rows and cancellation restores the prior selection",
    async () => {
      const canvas = page.locator(".catalogue");
      const r = await canvas.boundingBox();
      const a = await card(ids[0]).boundingBox();
      const before = await canvas.evaluate((el) => el.scrollTop);
      await page.mouse.move(a.x - 4, a.y - 4);
      await page.mouse.down();
      await page.mouse.move(a.x + 100, r.y + r.height - 3, { steps: 10 });
      await expect
        .poll(() => canvas.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(before + 300);
      await expect
        .poll(async () =>
          parseInt(await bar().locator("strong").innerText(), 10),
        )
        .toBeGreaterThan(12);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(bar()).toContainText("0 selected");
      await done();
      await reload();
    },
  );
  await check(
    "Themed collection groups reorder locally and dark selection controls remain readable",
    async () => {
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Enter Group test", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Sort", exact: true })
        .selectOption("manual");
      const list = page.locator(".tag-people-grid");
      const cards = list.locator(".portrait");
      const firstIds = await cards.evaluateAll((els) =>
        els.slice(0, 4).map((el) => el.dataset.portraitId),
      );
      await card(firstIds[0]).click({ modifiers: ["Control"] });
      await card(firstIds[1]).click({ modifiers: ["Control"] });
      await expect(bar()).toContainText("2 selected");
      await drag(firstIds[0], list, 3);
      await expect
        .poll(async () =>
          (await invoke("load_tags")).memberships
            .filter((m) => m.tagId === tagId)
            .map((m) => m.portraitId)
            .slice(0, 4),
        )
        .toEqual([firstIds[2], firstIds[0], firstIds[1], firstIds[3]]);
      assert.deepEqual(await ordered("blush"), ids);
      assert.equal(
        await bar().evaluate((el) => getComputedStyle(el).backgroundColor),
        "rgb(69, 69, 69)",
      );
      const notice = page.locator(".toast");
      if (await notice.isVisible()) {
        const n = await notice.boundingBox(),
          b = await bar().boundingBox();
        assert.ok(
          n.y + n.height < b.y,
          "Success notices must not cover the selection controls",
        );
      }
      await page.screenshot({
        path: "evidence/group-selection-collection.png",
      });
    },
  );
  await check(
    "Studio project deletion uses both dialogs without submitting unsaved project edits",
    async () => {
      await reload();
      await invoke("power_edit", {
        action: {
          kind: "project",
          id: null,
          name: "Protected project",
          notes: "Keep notes",
        },
      });
      const project = (await invoke("power_load")).projects.find(
        (p) => p.name === "Protected project",
      );
      await reload();
      await page.keyboard.press("Control+k");
      await page
        .getByRole("textbox", { name: "Search commands and portraits" })
        .fill("Project workspaces");
      await page
        .getByRole("button", {
          name: "Action · Project workspaces",
          exact: true,
        })
        .click();
      await page
        .getByRole("combobox", { name: "Current project" })
        .selectOption(project.id);
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Unsaved edit must not commit");
      await page
        .getByRole("button", { name: "Delete project", exact: true })
        .click();
      await expect(
        page.getByRole("dialog", {
          name: "Type Delete to continue",
          exact: true,
        }),
      ).toBeVisible();
      assert.equal(
        (await invoke("power_load")).projects.find((p) => p.id === project.id)
          .name,
        "Protected project",
      );
      await unlockDeleteWord(page);
      const final = page.getByRole("dialog", {
        name: "Delete project?",
        exact: true,
      });
      await expect(final).toBeVisible();
      assert.equal(
        (await invoke("power_load")).projects.find((p) => p.id === project.id)
          .name,
        "Protected project",
      );
      await final.getByRole("button", { name: "Yes", exact: true }).click();
      await expect
        .poll(async () =>
          (await invoke("power_load")).projects.some(
            (p) => p.id === project.id,
          ),
        )
        .toBe(false);
      assert.equal((await snapshot()).portraits.length, 1000);
    },
  );
  await check(
    "Tag deletion requires both stages, resets after cancellation and keeps portrait records",
    async () => {
      await reload();
      await page.getByRole("button", { name: "Collections", exact: true }).click();
      const open = async () => {
        await page
          .getByRole("button", {
            name: "More options for Group test",
            exact: true,
          })
          .click();
        await page
          .getByRole("button", { name: "Delete tag", exact: true })
          .click();
      };
      await open();
      await unlockDeleteWord(page);
      const final = page.getByRole("dialog", {
        name: "Delete collection?",
        exact: true,
      });
      await final.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.ok((await invoke("load_tags")).tags.some((t) => t.id === tagId));
      await open();
      await expect(page.getByLabel("Type Delete", { exact: true })).toHaveValue(
        "",
      );
      await unlockDeleteWord(page);
      await final
        .getByRole("button", { name: "Delete tag", exact: true })
        .click();
      await expect
        .poll(async () =>
          (await invoke("load_tags")).tags.some((t) => t.id === tagId),
        )
        .toBe(false);
      assert.equal((await snapshot()).portraits.length, 1000);
      assert.equal(
        await readFile(join(folder, "KEEP.txt"), "utf8"),
        "preserved",
      );
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack || e);
  console.error(e);
  if (page)
    await page
      .screenshot({ path: "evidence/group-selection-failure.png" })
      .catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/group-selection-native.json",
    JSON.stringify(report, null, 2),
  );
}
