import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

// The initial pink redesign, toolbar slider and independent column scroll were
// superseded by the user's editorial/shared-canvas requirements. This suite
// retains responsive geometry, native workflows, search and data preservation.
const root = resolve(`test-data/redesign-${Date.now()}`),
  port = 9341;
const report = { status: "PENDING", root, checks: [], layouts: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const field = () => page.locator(".catalogue");
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log(`PASS ${name}`);
}
async function home() {
  await field().evaluate((el) => {
    el.scrollLeft = Number(el.dataset.panOriginX);
    el.scrollTop = Number(el.dataset.panOriginY);
  });
  await expect(
    page.locator('.virtual-row[data-row="0"]').first(),
  ).toBeAttached();
}
try {
  await mkdir(root, { recursive: true });
  await mkdir("evidence", { recursive: true });
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    if (ready) break;
    await new Promise((done) => setTimeout(done, 150));
  }
  assert.ok(ready);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  page = context.pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await field().waitFor();
  await context.setOffline(true);
  const manifest = JSON.parse(await readFile("demo/manifest.json", "utf8"));
  for (const p of manifest)
    await invoke("save_portrait", {
      input: {
        id: null,
        sectionId: p.sectionId,
        displayName: p.displayName,
        notes: p.key,
        linkedFolderPath: null,
      },
      thumbnailSource: resolve("demo", p.thumbnail),
    });
  await invoke("save_settings", {
    sections: [],
    values: { portrait_size: 72 },
  });
  await page.reload();
  await page.locator(".portrait-photo img").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const before = await invoke("load_catalogue");
  const session = await context.newCDPSession(page);
  await check(
    "Current editorial palette, aligned touching panels, 2 px corners, portrait ratio and controls at three desktop widths",
    async () => {
      for (const [width, height] of [
        [1366, 768],
        [1672, 940],
        [1920, 1080],
      ]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await expect(async () => {
          const g = await page.evaluate((sections) => {
            const rect = (el) => {
              const r = el.getBoundingClientRect();
              return {
                x: r.x,
                y: r.y,
                right: r.right,
                bottom: r.bottom,
                width: r.width,
                height: r.height,
              };
            };
            return {
              width: innerWidth,
              overflow: document.documentElement.scrollWidth > innerWidth,
              panels: [...document.querySelectorAll(".section")].map(
                (el, i) => {
                  const n = document.createElement("span");
                  n.style.color = sections[i].color;
                  el.append(n);
                  const expected = getComputedStyle(n).color;
                  n.remove();
                  return {
                    ...rect(el),
                    color: getComputedStyle(el).backgroundColor,
                    expected,
                    radius: getComputedStyle(el).borderRadius,
                  };
                },
              ),
              photo: rect(document.querySelector(".portrait-photo")),
              font: getComputedStyle(document.querySelector(".portrait-name"))
                .fontFamily,
              label: getComputedStyle(document.querySelector(".portrait-name"))
                .fontSize,
              nav: rect(document.querySelector(".toolbar nav")),
              canvas: rect(document.querySelector(".catalogue")),
              rail: rect(document.querySelector(".gallery-sidebar-rail")),
            };
          }, before.sections);
          assert.equal(g.width, width);
          assert.equal(g.overflow, false);
          assert.equal(g.panels.length, 3);
          assert.equal(g.nav.width, 300);
          assert.equal(g.nav.height, 30);
          assert.ok(Math.abs(g.rail.y - g.canvas.y) < 1, JSON.stringify(g));
          for (let i = 0; i < 3; i++) {
            const p = g.panels[i];
            assert.equal(p.color, p.expected);
            assert.equal(p.radius, "2px");
            assert.ok(Math.abs(p.y - g.panels[0].y) < 1);
            assert.ok(Math.abs(p.height - g.panels[0].height) < 1);
            if (i) assert.ok(Math.abs(p.x - g.panels[i - 1].right) < 1);
          }
          assert.ok(Math.abs(g.photo.width / g.photo.height - 31 / 40) < 0.025);
          assert.ok(g.font.includes("Woodford Bourne PRO"));
          assert.equal(g.label, "9px");
          report.layouts.push(g);
        }).toPass({ timeout: 5000 });
        for (const name of [
          "Photo Installation Mode",
          "Name Editing Mode",
          "Folder Linking Mode",
          "Settings",
          "Customise",
        ])
          await expect(
            page.getByRole("button", { name, exact: true }),
          ).toBeInViewport();
        await page.screenshot({
          path: `evidence/redesign-${width}x${height}.png`,
        });
      }
    },
  );
  await check(
    "Ordinary wheel moves the shared field, including headings, without individual column scrolling",
    async () => {
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 1180,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await home();
      const tops = () =>
        page
          .locator(".section-heading")
          .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().top));
      const initial = await tops();
      const box = await field().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 400);
      await expect(async () => {
        const after = await tops(),
          deltas = after.map((top, i) => initial[i] - top);
        assert.ok(
          deltas.every((d) => d > 100),
          JSON.stringify(deltas),
        );
        assert.ok(Math.max(...deltas) - Math.min(...deltas) < 1);
        assert.deepEqual(
          await page
            .locator(".section-scroll")
            .evaluateAll((es) => es.map((e) => e.scrollTop)),
          [0, 0, 0],
        );
      }).toPass({ timeout: 5000 });
      await home();
    },
  );
  await check(
    "Section menus retain Add Portrait, settings and category focus workflows",
    async () => {
      const actions = () =>
        page.getByRole("button", {
          name: "Section actions for Powder",
          exact: true,
        });
      await actions().click();
      await page
        .getByRole("menuitem", { name: "Add Portrait", exact: true })
        .click();
      await expect(page.getByRole("combobox")).toHaveValue("powder");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await actions().click();
      await page
        .getByRole("menuitem", { name: "Catalogue settings", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await actions().click();
      await page
        .getByRole("menuitem", { name: "Focus Powder", exact: true })
        .click();
      await expect(page.getByRole("region")).toHaveCount(1);
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await expect(page.getByRole("region")).toHaveCount(3);
    },
  );
  await check(
    "Focus uses the full canvas with 32 px margins; scoped search and selection survive",
    async () => {
      await home();
      const first = page.getByRole("option").first();
      const name = await first.getAttribute("aria-label");
      await first.press("Space");
      await expect(first).toHaveAttribute("aria-selected", "true");
      for (const section of ["Blush", "Powder", "Cream"]) {
        await page.getByRole("button", { name: section, exact: true }).click();
        await expect(page.getByRole("region")).toHaveCount(1);
        await expect(async () => {
          const width = await field().evaluate((el) => el.clientWidth),
            panel = await page.getByRole("region").boundingBox();
          assert.ok(
            Math.abs(panel.width - (width - 64)) < 1,
            JSON.stringify({ width, panel }),
          );
        }).toPass({ timeout: 5000 });
      }
      await page
        .getByRole("textbox", { name: "Search portraits" })
        .fill("organisation-demo-v1-001");
      await expect(page.getByRole("contentinfo")).toContainText(
        "0 matches in Cream",
      );
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await expect(page.getByRole("contentinfo")).toContainText("1 matches");
      await expect(page.getByRole("option")).toHaveCount(1);
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await expect(
        page.getByRole("option", { name, exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    },
  );
  await check(
    "Ctrl-wheel enlarges the flat canvas without reflowing thumbnail rows",
    async () => {
      await home();
      const photo = page.locator(".portrait-photo").first();
      const beforeBox = await photo.boundingBox();
      const cols = () =>
        page
          .locator(".virtual-grid")
          .evaluateAll((es) => es.map((e) => e.dataset.columns));
      const original = await cols();
      await photo.hover();
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -120);
      await page.keyboard.up("Control");
      await expect(field()).toHaveAttribute("data-zoom-scale", String(80 / 72));
      const afterBox = await photo.boundingBox();
      assert.ok(afterBox.width > beforeBox.width);
      assert.deepEqual(await cols(), original);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, 120);
      await page.keyboard.up("Control");
      await expect(field()).toHaveAttribute("data-zoom-scale", "1");
    },
  );
  await check(
    "Custom section colours are applied; records and order survive offline reload",
    async () => {
      await expect
        .poll(async () =>
          Number((await invoke("load_catalogue")).settings.portrait_size),
        )
        .toBe(72);
      await invoke("save_settings", {
        sections: before.sections.map((s, i) =>
          i === 0 ? { ...s, color: "#bbddaa" } : s,
        ),
        values: {},
      });
      await page.reload();
      await expect(
        page.getByRole("region", { name: "Blush", exact: true }),
      ).toHaveCSS("background-color", "rgb(187, 221, 170)");
      await invoke("save_settings", { sections: before.sections, values: {} });
      const restored = await invoke("load_catalogue");
      await page.reload();
      await field().waitFor();
      const after = await invoke("load_catalogue");
      assert.deepEqual(after.portraits, before.portraits);
      assert.deepEqual(after.sections, restored.sections);
      for (let i = 0; i < after.sections.length; i++) {
        const { updatedAt: oldTime, ...oldSection } = before.sections[i];
        const { updatedAt: newTime, ...newSection } = after.sections[i];
        assert.deepEqual(newSection, oldSection);
        assert.ok(newTime >= oldTime);
      }
      assert.deepEqual(report.errors, []);
    },
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
  console.error(error);
} finally {
  await browser?.close();
  if (child?.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    "evidence/redesign-native.json",
    JSON.stringify(report, null, 2) + "\n",
  );
}
