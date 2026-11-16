import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(`test-data/categories-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
const child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
  windowsHide: true,
  stdio: "ignore",
  env: {
    ...process.env,
    ORGANISATION_DATA_DIR: root,
    ORGANISATION_SEED: "1000",
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9346",
  },
});
let browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const tab = (name) =>
  page
    .getByRole("navigation", { name: "Section focus" })
    .getByRole("button", { name, exact: true });
const panel = (name) => page.getByRole("region", { name, exact: true });
const scroll = (name) => panel(name).locator(".section-scroll");
const top = () =>
  page
    .locator(".catalogue")
    .evaluate((el) => el.scrollTop - Number(el.dataset.panOriginY));
const setTop = async (name, value) => {
  await page.locator(".catalogue").evaluate((el, n) => {
    el.scrollTop = Number(el.dataset.panOriginY) + n;
  }, value);
  await expect.poll(() => top(name)).toBe(value);
  await page.waitForTimeout(80);
};
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
async function full(name) {
  await expect(page.getByRole("region")).toHaveCount(1);
  await expect(tab(name)).toHaveAttribute("aria-pressed", "true");
  await expect(async () => {
    const p = await panel(name).boundingBox(),
      main = await page
        .locator(".catalogue")
        .evaluate((el) => ({ width: el.clientWidth, height: el.clientHeight }));
    assert.ok(
      Math.abs(p.width - (main.width - 64)) < 1 && p.height >= main.height - 65,
      JSON.stringify({ p, main }),
    );
  }).toPass({ timeout: 5000 });
  assert.equal(
    await page
      .locator(".section[hidden]")
      .evaluateAll((nodes) =>
        nodes.every(
          (n) =>
            n.getBoundingClientRect().width === 0 &&
            Array.from(n.querySelectorAll("button,[tabindex]")).every(
              (b) => !b.checkVisibility(),
            ),
        ),
      ),
    true,
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
}
try {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9346/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9346");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  const before = await invoke("load_catalogue");
  await check(
    "All uses three equal panels; headings and tabs share full-width focus without toggling off",
    async () => {
      const widths = await page
        .getByRole("region")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().width),
        );
      assert.equal(widths.length, 3);
      assert.ok(Math.max(...widths) - Math.min(...widths) < 1);
      for (const name of ["Blush", "Powder", "Cream"]) {
        await tab("ALL").click();
        await page
          .getByRole("button", { name: `Show ${name} category` })
          .click();
        await full(name);
        await tab(name).click();
        await full(name);
      }
      for (const name of ["Blush", "Powder", "Cream"]) {
        await tab(name).click();
        await full(name);
      }
      await page.screenshot({ path: "evidence/categories-focus.png" });
    },
  );
  await check(
    "Overview and focus use only the shared canvas; entering a category returns to base while All preserves the shared camera",
    async () => {
      await tab("ALL").click();
      await page.locator(".section-scroll").evaluateAll((es) =>
        es.forEach((el) => {
          el.scrollTop = 1800;
        }),
      );
      assert.deepEqual(
        await page
          .locator(".section-scroll")
          .evaluateAll((es) => es.map((el) => el.scrollTop)),
        [0, 0, 0],
      );
      await setTop("Blush", 500);
      for (const name of ["Blush", "Powder", "ALL"]) {
        await tab(name).click();
        await expect.poll(top).toBe(name === "ALL" ? 400 : 0);
        await expect(page.locator(".catalogue")).toHaveAttribute(
          "data-zoom-scale",
          "1",
        );
        assert.ok(
          (
            await page
              .locator(".section-scroll")
              .evaluateAll((es) => es.map((el) => el.scrollTop))
          ).every((n) => n === 0),
        );
        if (name !== "ALL") await setTop(name, 400);
      }
    },
  );
  await check(
    "Selection and search survive switches; focus returns zoom to base and adds columns instead of oversized tiles",
    async () => {
      await tab("ALL").click();
      await setTop("Blush", 0);
      const card = panel("Blush").getByRole("option").first();
      const name = await card.getAttribute("aria-label");
      await card.press("Space");
      const overview = await card.locator(".portrait-photo").boundingBox();
      const cols = await panel("Blush")
        .locator(".virtual-row")
        .first()
        .getByRole("option")
        .count();
      await tab("Blush").click();
      await setTop("Blush", 0);
      await expect(
        page.getByRole("option", { name, exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      const expanded = await page
        .getByRole("option", { name, exact: true })
        .locator(".portrait-photo")
        .boundingBox();
      assert.ok(expanded.width < overview.width * 1.3);
      assert.ok(
        (await panel("Blush")
          .locator(".virtual-row")
          .first()
          .getByRole("option")
          .count()) > cols,
      );
      await page.locator(".portrait-photo").first().hover();
      await page.keyboard.down("Control");
      for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -120);
      await page.keyboard.up("Control");
      await expect
        .poll(
          async () => (await invoke("load_catalogue")).settings.portrait_size,
        )
        .toBeGreaterThan(96);
      const resized = (await invoke("load_catalogue")).settings.portrait_size;
      assert.ok(resized > 96);
      await tab("Cream").click();
      await expect
        .poll(
          async () => (await invoke("load_catalogue")).settings.portrait_size,
        )
        .toBe(72);
      await tab("ALL").click();
      await expect
        .poll(
          async () => (await invoke("load_catalogue")).settings.portrait_size,
        )
        .toBe(72);
      await page.getByRole("textbox", { name: "Search portraits" }).fill(name);
      await tab("Powder").click();
      await expect(
        page.getByRole("heading", { name: "No portraits found" }),
      ).toBeVisible();
      await tab("Blush").click();
      await expect(
        page.getByRole("option", { name, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Search portraits" }),
      ).toHaveValue(name);
      await tab("ALL").click();
      await expect(page.getByRole("option")).toHaveCount(1);
      await page.getByRole("button", { name: "Clear search" }).click();
    },
  );
  await check(
    "Portrait selection, overflow and scroll interactions never change category view",
    async () => {
      await tab("ALL").click();
      const card = panel("Blush").getByRole("option").first();
      await card.press("Space");
      await expect(page.getByRole("region")).toHaveCount(3);
      await card.click({ button: "right" });
      await expect(page.getByRole("main")).not.toHaveClass(/focus/);
      await page
        .getByRole("menu")
        .locator("button:not(:disabled)")
        .first()
        .press("Escape");
      await page
        .getByRole("button", { name: "Section actions for Powder" })
        .click();
      await expect(page.getByRole("region")).toHaveCount(3);
      await page
        .getByRole("menu")
        .locator("button:not(:disabled)")
        .first()
        .press("Escape");
      await setTop("Blush", 500);
      await expect(tab("ALL")).toHaveAttribute("aria-pressed", "true");
    },
  );
  await check(
    "Minimum and large windows keep controls visible, panels full-height, and no horizontal scrolling",
    async () => {
      const session = await browser.contexts()[0].newCDPSession(page);
      for (const [width, height] of [
        [1180, 720],
        [1672, 940],
        [1920, 1080],
      ]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        for (const name of ["ALL", "Blush", "Powder", "Cream"]) {
          await tab(name).click();
          if (name !== "ALL") await full(name);
          for (const locator of [
            page.getByRole("heading", { name: "ORGANISATION", exact: true }),
            page.getByRole("textbox", { name: "Search portraits" }),
            page.getByRole("button", {
              name: "Photo Installation Mode",
              exact: true,
            }),
            page.getByRole("button", { name: "Catalogue settings", exact: true }),
          ])
            await expect(locator).toBeInViewport();
        }
      }
      await session.send("Emulation.clearDeviceMetricsOverride");
      await tab("ALL").click();
      await page.screenshot({ path: "evidence/categories-overview.png" });
    },
  );
  await check(
    "Switching views does not change portrait rows, category records, folders or notes",
    async () => {
      const after = await invoke("load_catalogue");
      assert.deepEqual(after.portraits, before.portraits);
      assert.deepEqual(after.sections, before.sections);
    },
  );
  await check(
    "An actually empty category still fills the content area with its pastel and empty state",
    async () => {
      // Delete only this suite's fixture rows after proving navigation preserves data.
      for (const p of before.portraits.filter((p) => p.sectionId === "cream"))
        await invoke("delete_portrait", { id: p.id });
      await invoke("save_settings", {
        sections: [],
        values: { last_view_mode: "focus", last_focused_section_id: "cream" },
      });
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Room for a collection" }),
      ).toBeVisible();
      await full("Cream");
      await expect(panel("Cream")).toHaveCSS(
        "background-color",
        "rgb(245, 238, 219)",
      );
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.failure = String(e.stack ?? e);
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  await writeFile(
    "evidence/categories-native.json",
    JSON.stringify(report, null, 2),
  );
}
