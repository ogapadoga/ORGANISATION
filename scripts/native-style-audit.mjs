import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const phase = process.argv.includes("--before") ? "before" : "after";
const root = resolve(`test-data/style-audit-${Date.now()}`),
  port = 9372;
await mkdir(root, { recursive: true });
let child, browser, page;
const report = { status: "PENDING", root, checks: [], errors: [] };
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function check(name, fn) {
  try {
    const details = await fn();
    report.checks.push({ name, status: "PASS", details });
    console.log("PASS " + name);
  } catch (e) {
    report.checks.push({ name, status: "FAIL", error: String(e.stack ?? e) });
    console.log("FAIL " + name + " " + String(e));
  }
}
const rgb = (s) => s.match(/[\d.]+/g).map(Number);
const lum = (c) =>
  c
    .slice(0, 3)
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) =>
  (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
try {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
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
  const data = await invoke("load_catalogue");
  const tagIds = [];
  for (const name of [
    "A Long Collection Name",
    "Soft Romantic",
    "Earth Archive",
  ])
    tagIds.push(
      await invoke("save_tag", {
        input: {
          id: null,
          name,
          description: "",
          themeId: "minimal",
          overrides: {},
          pinned: false,
        },
      }),
    );
  const members = data.portraits
    .filter((p) => p.sectionId === "blush")
    .slice(0, 24);
  for (const p of members)
    await invoke("save_portrait", {
      input: {
        id: p.id,
        displayName: `Alexandria Montgomery ${p.displayName}`,
        sectionId: p.sectionId,
        notes: p.notes,
        linkedFolderPath: join(root, "Unavailable folder"),
      },
      thumbnailSource: resolve("demo/portraits/001.jpg"),
    });
  await invoke("assign_tags", {
    portraitIds: members.map((p) => p.id),
    tagIds,
    mode: "add",
  });
  await invoke("save_settings", {
    sections: [],
    values: {
      portrait_size: 72,
      tag_chip_visibility: "three",
      thumbnail_corner_radius: 3,
      thumbnail_overlay_enabled: false,
    },
  });
  await page.reload();
  await page.locator(".portrait").first().waitFor();
  const session = await browser.contexts()[0].newCDPSession(page);
  await session.send("Emulation.setDeviceMetricsOverride", {
    width: 1180,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const first = () =>
    page
      .getByRole("region", { name: "Blush", exact: true })
      .getByRole("option")
      .first();
  await check(
    "Selected portrait keeps its selection outline under the pointer",
    async () => {
      await first().press("Space");
      await expect(first()).toHaveAttribute("aria-selected", "true");
      const selectionBeforeHover = await first()
        .locator(".portrait-photo")
        .evaluate((e) => getComputedStyle(e).outlineColor);
      await first().locator(".portrait-photo").hover();
      const s = await first()
        .locator(".portrait-photo")
        .evaluate((e) => ({
          outline: getComputedStyle(e).outlineColor,
          ring: getComputedStyle(e).getPropertyValue("--section-ring").trim(),
        }));
      assert.equal(s.outline, selectionBeforeHover);
      assert.equal(s.outline, "rgb(65, 102, 156)");
      await expect(first().locator(".portrait-photo")).toHaveCSS(
        "outline-width",
        "2px",
      );
      return s;
    },
  );
  await check(
    "Drag target keeps its distinct outline under the pointer",
    async () => {
      const target = page
        .getByRole("region", { name: "Blush", exact: true })
        .getByRole("option")
        .nth(1);
      await target.locator(".portrait-photo").hover();
      const transfer = await page.evaluateHandle((id) => {
        const d = new DataTransfer();
        d.setData("application/x-organisation-portrait", id);
        return d;
      }, members[0].id);
      await target.dispatchEvent("dragover", { dataTransfer: transfer });
      const s = await target.locator(".portrait-photo").evaluate((e) => ({
        outline: getComputedStyle(e).outlineColor,
        ring: getComputedStyle(e).getPropertyValue("--section-ring").trim(),
      }));
      await target.dispatchEvent("dragleave");
      await transfer.dispose();
      const expected = await target.evaluate((e) => {
        const n = document.createElement("span");
        n.style.color = "var(--section-ring)";
        e.append(n);
        const c = getComputedStyle(n).color;
        n.remove();
        return c;
      });
      assert.equal(s.outline, expected);
      return s;
    },
  );
  await check(
    "Wrapped names, unavailable folders and three tags do not overlap rows",
    async () => {
      await expect(first().locator(".status-label")).toBeVisible();
      await page.waitForTimeout(200);
      const rows = await page
        .getByRole("region", { name: "Blush", exact: true })
        .locator(".virtual-row")
        .evaluateAll((es) =>
          es.slice(0, 3).map((e) => {
            const r = e.getBoundingClientRect();
            return { y: r.y, bottom: r.bottom, height: r.height };
          }),
        );
      assert.ok(rows[0].bottom + 4 <= rows[1].y, JSON.stringify(rows));
      return rows;
    },
  );
  await check(
    "Tag chips and small labels stay readable on custom backgrounds",
    async () => {
      const results = [];
      for (const color of ["#112233", "#777777", "#B8D8F0"]) {
        await invoke("save_settings", {
          sections: data.sections.map((s) => ({
            ...s,
            color: s.id === "blush" ? color : s.color,
          })),
          values: {},
        });
        await page.reload();
        await first().locator(".tag-chip").first().waitFor();
        const s = await first()
          .locator(".tag-chip")
          .first()
          .evaluate((e) => {
            const panel = e.closest(".section");
            return {
              ink: getComputedStyle(e).color,
              chip: getComputedStyle(e).backgroundColor,
              panel: getComputedStyle(panel).backgroundColor,
              muted: getComputedStyle(
                panel.querySelector(".section-heading small"),
              ).color,
              name: getComputedStyle(panel.querySelector(".portrait-name"))
                .color,
              ring: getComputedStyle(panel)
                .getPropertyValue("--section-ring")
                .trim(),
            };
          });
        const base = rgb(s.panel),
          chip = rgb(s.chip),
          alpha = chip[3] ?? 1,
          background = chip.map((v, i) =>
            i < 3 ? v * alpha + base[i] * (1 - alpha) : v,
          );
        const ratios = {
          color,
          chip: contrast(rgb(s.ink), background),
          muted: contrast(rgb(s.muted), base),
          name: contrast(rgb(s.name), base),
          ring: contrast(
            [1, 3, 5].map((i) => parseInt(s.ring.slice(i, i + 2), 16)),
            base,
          ),
        };
        results.push(ratios);
      }
      report.colourRatios = results;
      assert.ok(
        results.every(
          (r) =>
            r.chip >= 4.5 && r.muted >= 4.5 && r.name >= 4.5 && r.ring >= 3,
        ),
        JSON.stringify(results),
      );
      return results;
    },
  );
  await check(
    "Real drag gestures reorder all columns and move a portrait without losing its data",
    async () => {
      for (const name of ["Blush", "Powder", "Cream"]) {
        const cards = page
          .getByRole("region", { name, exact: true })
          .getByRole("option");
        const second = await cards.nth(1).getAttribute("aria-label");
        await cards.nth(1).dragTo(cards.nth(0));
        await expect(cards.first()).toHaveAttribute("aria-label", second);
      }
      const source = first(),
        name = await source.getAttribute("aria-label");
      const before = (await invoke("load_catalogue")).portraits.find(
        (p) => p.displayName === name,
      );
      await source.dragTo(
        page
          .getByRole("region", { name: "Powder", exact: true })
          .getByRole("option")
          .first(),
      );
      await expect(
        page
          .getByRole("region", { name: "Powder", exact: true })
          .getByRole("option")
          .first(),
      ).toHaveAttribute("aria-label", name);
      const after = (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === before.id,
      );
      assert.equal(after.sectionId, "powder");
      for (const key of [
        "displayName",
        "thumbnailPath",
        "linkedFolderPath",
        "notes",
        "tagIds",
      ])
        assert.deepEqual(after[key], before[key]);
      await page.reload();
      await expect(
        page
          .getByRole("region", { name: "Powder", exact: true })
          .getByRole("option")
          .first(),
      ).toHaveAttribute("aria-label", name);
    },
  );
  await check(
    "Forty-character category names stay within compact switcher segments",
    async () => {
      await page
        .getByRole("button", { name: "Catalogue settings", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Column 1", exact: true })
        .fill("ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMN");
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      const button = page
        .getByRole("navigation", { name: "Section focus" })
        .getByRole("button")
        .nth(1);
      const style = await button.evaluate((e) => ({
        width: e.clientWidth,
        scroll: e.scrollWidth,
        overflow: getComputedStyle(e).overflow,
        ellipsis: getComputedStyle(e).textOverflow,
        whiteSpace: getComputedStyle(e).whiteSpace,
      }));
      assert.ok(
        style.scroll <= style.width ||
          (style.overflow === "hidden" && style.ellipsis === "ellipsis"),
        JSON.stringify(style),
      );
      return style;
    },
  );
  await check(
    "Folder-action preference hides gallery icons and restores them",
    async () => {
      await page
        .getByRole("button", { name: "Catalogue settings", exact: true })
        .click();
      await page
        .getByRole("checkbox", { name: "Show folder actions on portraits" })
        .uncheck();
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(
        page.locator(".editorial-gallery .folder-action"),
      ).toHaveCount(0);
      await page
        .getByRole("button", { name: "Catalogue settings", exact: true })
        .click();
      await page
        .getByRole("checkbox", { name: "Show folder actions on portraits" })
        .check();
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(
        page.locator(".editorial-gallery .folder-action").first(),
      ).toBeVisible();
    },
  );
  await page.screenshot({ path: `evidence/style-audit-${phase}.png` });
  report.status =
    report.checks.every((c) => c.status === "PASS") &&
    report.errors.length === 0
      ? "PASS"
      : "FAIL";
  if (report.status === "FAIL") process.exitCode = 1;
} catch (e) {
  report.status = "FAIL";
  report.error = String(e.stack ?? e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child?.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    `evidence/style-audit-${phase}.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(report.status);
}
