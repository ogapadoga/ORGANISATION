import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
export async function polishChecks({ page, browser, invoke, check, root }) {
  const all = () => invoke("load_tags");
  const tag = async (name) => (await all()).tags.find((t) => t.name === name);
  const open = async (name) =>
    page.getByRole("button", { name: `Open ${name}`, exact: true }).click();
  const back = () =>
    page.getByRole("button", { name: "← Collections", exact: true }).click();
  const editor = () => page.getByRole("dialog", { name: /^Theme ·/ });
  const editTheme = () =>
    page.getByRole("button", { name: "Theme", exact: true }).click();
  const before = (await invoke("load_catalogue")).portraits;
  await check(
    "Theme editor previews, cancels and saves independent per-tag changes",
    async () => {
      const base = await tag("World lunar");
      await invoke("save_tag", {
        input: { ...base, id: null, name: "Lunar sibling" },
      });
      await page.reload();
      await page.getByRole("button", { name: "Collections", exact: true }).click();
      await open("World lunar");
      await editTheme();
      await editor()
        .getByLabel("Preset", { exact: true })
        .selectOption("crimson");
      await editor()
        .getByRole("button", { name: "Apply preset", exact: true })
        .click();
      await expect(editor().locator(".theme-live-world")).toHaveAttribute(
        "data-frame",
        "cathedral",
      );
      await editor()
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      assert.deepEqual(await tag("World lunar"), base);
      await editTheme();
      await editor().getByLabel("Background", { exact: true }).fill("#14281e");
      await expect(editor().locator(".theme-live-world")).toHaveCSS(
        "background-color",
        "rgb(20, 40, 30)",
      );
      await editor()
        .getByRole("button", { name: "Cards", exact: true })
        .click();
      await editor().getByLabel("Corner radius", { exact: true }).fill("8");
      await page.screenshot({
        path: resolve("evidence/tags-theme-editor.png"),
      });
      await editor()
        .getByRole("button", { name: "Save changes", exact: true })
        .click();
      await expect(editor()).toHaveCount(0);
      const saved = await tag("World lunar");
      assert.equal(saved.overrides.background, "#14281e");
      assert.equal(saved.overrides.radius, 8);
      assert.deepEqual((await tag("Lunar sibling")).overrides, base.overrides);
      await editTheme();
      await editor()
        .getByRole("button", { name: "Reset to preset", exact: true })
        .click();
      await expect(
        editor().getByLabel("Background", { exact: true }),
      ).toHaveValue("#101c19");
      await editor()
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      assert.equal((await tag("World lunar")).overrides.radius, 8);
      await back();
    },
  );
  await check(
    "Copy theme, duplicate theme and named local presets preserve independent settings",
    async () => {
      await open("World crimson");
      await editTheme();
      await editor()
        .getByLabel("Copy theme from", { exact: true })
        .selectOption((await tag("World lunar")).id);
      await editor()
        .getByRole("button", { name: "Copy theme", exact: true })
        .click();
      await editor().getByLabel("New preset name").fill("Personal moonlight");
      await editor()
        .getByRole("button", { name: "Save as new preset", exact: true })
        .click();
      await expect(editor().locator("p[role=status]")).toContainText(
        "Personal moonlight",
      );
      await editor()
        .getByRole("button", { name: "Duplicate theme", exact: true })
        .click();
      await expect(editor().locator("p[role=status]")).toContainText(
        "theme copy",
      );
      await editor()
        .getByRole("button", { name: "Save changes", exact: true })
        .click();
      await expect(editor()).toHaveCount(0);
      const copied = await tag("World crimson");
      assert.equal(copied.themeId, "lunar");
      assert.equal(copied.overrides.radius, 8);
      const preset = (await all()).presets.find(
        (p) => p.name === "Personal moonlight",
      );
      assert.equal(preset.baseThemeId, "lunar");
      assert.equal(preset.overrides.radius, 8);
      await editTheme();
      await editor()
        .getByLabel("Preset", { exact: true })
        .selectOption("crimson");
      await editor()
        .getByRole("button", { name: "Apply preset", exact: true })
        .click();
      await editor()
        .getByRole("button", { name: "Save changes", exact: true })
        .click();
      await expect(editor()).toHaveCount(0);
      await back();
      const sibling = await tag("Lunar sibling");
      await invoke("save_tag", { input: { ...sibling, themeId: preset.id } });
    },
  );
  await check(
    "Bulk assign and remove across columns keeps unrelated tags and original people",
    async () => {
      await open("Empty collection");
      await page
        .locator(".tag-world-nav")
        .getByRole("button", { name: "Assign people", exact: true })
        .click();
      let modal = page.getByRole("dialog", { name: /^Assign people/ });
      await modal
        .getByLabel("Original column", { exact: true })
        .selectOption("cream");
      await modal
        .getByRole("button", { name: "Select all results", exact: true })
        .click();
      await modal
        .getByRole("button", { name: "Assign selected people", exact: true })
        .click();
      await expect(modal).toHaveCount(0);
      const empty = await tag("Empty collection");
      const cream = before.filter((p) => p.sectionId === "cream");
      assert.equal(
        (await all()).memberships.filter((m) => m.tagId === empty.id).length,
        cream.length,
      );
      await page
        .locator(".tag-world-nav")
        .getByRole("button", { name: "Assign people", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: /^Assign people/ });
      await modal.getByLabel("Action", { exact: true }).selectOption("remove");
      await modal
        .getByRole("button", { name: "Select all results", exact: true })
        .click();
      await modal
        .getByRole("button", {
          name: "Remove selected memberships",
          exact: true,
        })
        .click();
      await expect(modal).toHaveCount(0);
      assert.equal(
        (await all()).memberships.filter((m) => m.tagId === empty.id).length,
        0,
      );
      assert.deepEqual((await invoke("load_catalogue")).portraits, before);
      await back();
    },
  );
  await check(
    "Hub bulk tagging supports selected people and preserves unrelated memberships",
    async () => {
      await page
        .getByRole("button", { name: "Add people", exact: true })
        .click();
      let picker = page.getByRole("dialog", {
        name: "Select people to collection",
        exact: true,
      });
      await picker.getByRole("checkbox").nth(0).check();
      await picker.getByRole("checkbox").nth(1).check();
      await picker
        .getByRole("button", { name: "Choose collections", exact: true })
        .click();
      let assignment = page.getByRole("dialog", {
        name: "Collections for 2 people",
        exact: true,
      });
      await assignment.getByLabel("Empty collection", { exact: true }).check();
      await assignment
        .getByRole("button", { name: "Apply", exact: true })
        .click();
      await expect(assignment).toHaveCount(0);
      const emptyId = (await tag("Empty collection")).id;
      assert.equal(
        (await all()).memberships.filter((m) => m.tagId === emptyId).length,
        2,
      );
    },
  );
  await check(
    "Tag duplication is empty, merge confirms and transfers membership, deletion preserves people",
    async () => {
      await page
        .getByRole("button", {
          name: "More options for World lunar",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", { name: "Duplicate collection", exact: true })
        .click();
      let modal = page.getByRole("dialog", {
        name: "Duplicate collection",
        exact: true,
      });
      await modal.getByLabel("New tag name").fill("Mystical duplicate");
      await modal
        .getByRole("button", { name: "Create duplicate", exact: true })
        .click();
      await expect(modal).toHaveCount(0);
      const duplicate = await tag("Mystical duplicate");
      assert.equal(
        (await all()).memberships.filter((m) => m.tagId === duplicate.id)
          .length,
        0,
      );
      assert.equal(duplicate.overrides.radius, 8);
      await page
        .getByRole("button", {
          name: "More options for Empty collection",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", { name: "Merge into…", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: "Merge collection?", exact: true });
      await modal
        .getByLabel("Merge into", { exact: true })
        .selectOption(duplicate.id);
      await modal
        .getByRole("button", {
          name: "Merge and remove source collection",
          exact: true,
        })
        .click();
      await expect(modal).toHaveCount(0);
      assert.equal(await tag("Empty collection"), undefined);
      assert.equal(
        (await all()).memberships.filter((m) => m.tagId === duplicate.id)
          .length,
        2,
      );
      const original = (await invoke("load_catalogue")).portraits.map(
        ({ tagIds, ...p }) => p,
      );
      await page
        .getByRole("button", {
          name: "More options for Mystical duplicate",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", { name: "Delete tag", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: "Delete collection?", exact: true });
      await expect(modal).toContainText("2 people");
      await modal
        .getByRole("button", { name: "Delete tag", exact: true })
        .click();
      await expect(modal).toHaveCount(0);
      assert.deepEqual(
        (await invoke("load_catalogue")).portraits.map(({ tagIds, ...p }) => p),
        original,
      );
    },
  );
  await check(
    "Pin, manual hub order and portrait tag order save without moving colour columns",
    async () => {
      await page
        .getByRole("button", { name: "Pin World lunar", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Unpin World lunar", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", {
          name: "More options for World earth",
          exact: true,
        })
        .click();
      const old = (await tag("World earth")).sortOrder;
      await page
        .getByRole("button", { name: "Move earlier", exact: true })
        .click();
      await expect
        .poll(async () => (await tag("World earth")).sortOrder)
        .toBeLessThan(old);
      await open("World lunar");
      await page.getByLabel("Sort", { exact: true }).selectOption("manual");
      const cards = page.locator(".tag-people-grid .portrait");
      const first = await cards.nth(0).getAttribute("aria-label"),
        second = await cards.nth(1).getAttribute("aria-label");
      await cards.nth(1).dragTo(cards.nth(0));
      await expect(cards.first()).toHaveAttribute("aria-label", second);
      assert.notEqual(first, second);
      assert.deepEqual(
        (await invoke("load_catalogue")).portraits.map(({ tagIds, ...p }) => p),
        before.map(({ tagIds, ...p }) => p),
      );
      await page.getByLabel("Collection portrait size").fill("180");
      await page.waitForTimeout(500);
      await back();
    },
  );
  await check(
    "Themed folder action and name editing use the same original portrait",
    async () => {
      const folder = join(root, "Linked folder 空间");
      await mkdir(folder);
      await writeFile(join(folder, "keep.txt"), "untouched");
      const p = before[0];
      await invoke("link_folder", { kind: "portrait", id: p.id, path: folder });
      await page.reload();
      await page.getByRole("button", { name: "Collections", exact: true }).click();
      await open("World lunar");
      await page.getByLabel("Search collection people").fill(p.displayName);
      await page
        .getByRole("button", {
          name: `Open folder for ${p.displayName}`,
          exact: true,
        })
        .click();
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).portraits.find(
              (x) => x.id === p.id,
            ).lastOpenedAt,
        )
        .toBeTruthy();
      assert.equal(
        await readFile(join(folder, "keep.txt"), "utf8"),
        "untouched",
      );
      await page.getByText("Editing modes", { exact: true }).click();
      await page
        .getByRole("button", { name: "Name Editing Mode", exact: true })
        .click();
      await page.getByText("Editing modes", { exact: true }).click();
      await page.locator(`.tag-world [data-name-id="${p.id}"]`).hover();
      const input = page.locator(".tag-world [data-name-input]");
      await input.fill("Renamed inside tag");
      await input.press("Enter");
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).portraits.find(
              (x) => x.id === p.id,
            ).displayName,
        )
        .toBe("Renamed inside tag");
      await page.getByLabel("Search collection people").fill("");
      await page.getByText("Editing modes", { exact: true }).click();
      await page
        .getByRole("button", { name: "Name Editing Mode", exact: true })
        .click();
      await back();
    },
  );
  await check(
    "Rapid world switching has bounded DOM and listener counts with no stale theme",
    async () => {
      const session = await browser.contexts()[0].newCDPSession(page);
      await session.send("Performance.enable");
      const metrics = async () => {
        await session.send("HeapProfiler.collectGarbage");
        return Object.fromEntries(
          (await session.send("Performance.getMetrics")).metrics.map((m) => [
            m.name,
            m.value,
          ]),
        );
      };
      await open("World minimal");
      const first = await metrics();
      await back();
      for (let i = 0; i < 20; i++) {
        const theme = ["lunar", "crimson", "editorial", "corporate", "minimal"][
          i % 5
        ];
        await open(`World ${theme}`);
        await expect(page.locator(".tag-world")).toHaveAttribute(
          "data-theme",
          theme,
        );
        await expect(page.locator(".tag-world-footer")).toContainText(
          "120 people",
        );
        if (i < 19) await back();
      }
      const last = await metrics();
      assert.ok(
        last.Nodes < first.Nodes + 300,
        JSON.stringify({ first, last }),
      );
      assert.ok(
        last.JSEventListeners < first.JSEventListeners + 100,
        JSON.stringify({ first, last }),
      );
      assert.ok(
        last.JSHeapUsedSize < first.JSHeapUsedSize + 12_000_000,
        JSON.stringify({ first, last }),
      );
      await session.detach();
      await back();
    },
  );
  await check(
    "A 10,000-person collection virtualizes cards and filters without duplicating people",
    async () => {
      const people = (await invoke("load_catalogue")).portraits;
      const target = await tag("Lunar sibling");
      await invoke("assign_tags", {
        portraitIds: people.map((p) => p.id),
        tagIds: [target.id],
        mode: "add",
      });
      await page.reload();
      await page.getByRole("button", { name: "Collections", exact: true }).click();
      await open("Lunar sibling");
      await expect(page.locator(".tag-world-footer")).toContainText(
        `${people.length} people`,
      );
      assert.ok(
        (await page.locator(".tag-people-grid .portrait").count()) < 150,
      );
      await page.locator(".tag-people-scroll").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForTimeout(150);
      assert.ok(
        (await page.locator(".tag-people-grid .portrait").count()) < 150,
      );
      await page.getByLabel("Search collection people").fill("Portrait 9999");
      await expect(page.locator(".tag-world-footer")).toContainText("1 shown");
      await page.getByLabel("Search collection people").fill("");
      await back();
    },
  );
}
