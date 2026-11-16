import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/room-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let browser, child, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function check(name, run) {
  await run();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
try {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ORGANISATION_SEED: "1000",
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9362",
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9362/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9362");
  const context = browser.contexts()[0];
  page = context.pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await context.setOffline(true);
  await check("Empty Room offers the real Tags creation page", async () => {
    await page.getByRole("button", { name: "Room", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Your Room is ready" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Create a tag", exact: true })
      .click();
    await expect(page.getByRole("main", { name: "Collections Hub" })).toBeVisible();
  });
  const data = await invoke("load_catalogue");
  const themes = [
    ["lunar", "Lunar Ritual"],
    ["crimson", "Crimson Cathedral"],
    ["gothic", "Gothic Manor"],
    ["celestial", "Celestial Archive"],
    ["editorial", "Luxury Editorial"],
    ["romantic", "Soft Romantic"],
    ["corporate", "Corporate Intelligence"],
    ["vault", "Data Vault"],
    ["earth", "Earth Archive"],
    ["minimal", "Minimal Monochrome"],
  ];
  const tags = [];
  for (const [themeId, name] of themes) {
    const id = await invoke("save_tag", {
      input: {
        id: null,
        name,
        description: "Room test collection",
        themeId,
        overrides: {},
        pinned: false,
      },
    });
    await invoke("assign_tags", {
      portraitIds: data.portraits.slice(0, 15).map((p) => p.id),
      tagIds: [id],
      mode: "add",
    });
    tags.push({ id, name, themeId });
  }
  await page.reload();
  const original = await invoke("load_catalogue");
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await check(
    "Ten live doorways show saved themes and counts; each opens and returns to Room",
    async () => {
      await expect(page.locator(".room-door")).toHaveCount(10);
      for (const tag of tags) {
        const door = page.getByRole("button", {
          name: `Enter ${tag.name}`,
          exact: true,
        });
        await expect(door).toContainText("15 portraits");
        await expect(door).toHaveAttribute("data-theme", tag.themeId);
        await door.click();
        await expect(page.locator(".tag-world")).toHaveAttribute(
          "data-theme",
          tag.themeId,
        );
        await expect(page.locator(".tag-world-footer")).toContainText(
          "15 people",
        );
        await page
          .getByRole("button", { name: "← Back to Room", exact: true })
          .click();
        await expect(
          page.getByRole("main", { name: "Room", exact: true }),
        ).toBeVisible();
      }
    },
  );
  await check(
    "Search, no results, clear and keyboard entry work; query survives returning",
    async () => {
      const search = page.getByRole("searchbox", { name: "Find a collection" });
      await search.fill("cRiMsOn");
      await expect(page.locator(".room-door:visible")).toHaveCount(1);
      const door = page.getByRole("button", {
        name: "Enter Crimson Cathedral",
      });
      await door.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator(".tag-world")).toHaveAttribute(
        "data-theme",
        "crimson",
      );
      await page.getByRole("button", { name: "← Back to Room" }).click();
      await expect(search).toHaveValue("cRiMsOn");
      await search.fill("no such collection");
      await expect(
        page.getByRole("heading", { name: "No matching doorways" }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await expect(page.locator(".room-door:visible")).toHaveCount(10);
    },
  );
  await check(
    "Room, Tags, Portraits and Customise routes preserve correct return destination",
    async () => {
      await page
        .getByRole("navigation", { name: "Room navigation" })
        .getByRole("button", { name: "Collections", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Open Lunar Ritual", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "← Collections", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("navigation", { name: "Room navigation" })
        .getByRole("button", { name: "Customise", exact: true })
        .click();
      await page
        .getByRole("navigation", { name: "Application pages" })
        .getByRole("button", { name: "Room", exact: true })
        .click();
      await expect(
        page.getByRole("main", { name: "Room", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("navigation", { name: "Room navigation" })
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "ORGANISATION", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Room", exact: true }).click();
    },
  );
  await check(
    "Navigation does not alter catalogue, themes, memberships or preferences",
    async () => {
      assert.deepEqual(await invoke("load_catalogue"), original);
    },
  );
  const session = await context.newCDPSession(page);
  await check(
    "Room and catalogue header fit three desktop sizes, with distinct theme colours",
    async () => {
      for (const [width, height] of [
        [1180, 720],
        [1440, 960],
        [1920, 1080],
      ]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await expect(page.locator(".room-grid")).toBeVisible();
        assert.ok(
          await page
            .locator(".room-main")
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        const colours = await page
          .locator(".room-door")
          .evaluateAll((nodes) =>
            nodes.map((n) => getComputedStyle(n).backgroundColor),
          );
        assert.ok(new Set(colours).size >= 9);
        await page.screenshot({ path: resolve(`evidence/room-${width}.png`) });
        await page
          .getByRole("navigation", { name: "Room navigation" })
          .getByRole("button", { name: "Portraits", exact: true })
          .click();
        const bounds = await page.locator(".top-actions").evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: window.innerWidth };
        });
        assert.ok(bounds.left >= 0 && bounds.right <= bounds.width);
        await page.getByRole("button", { name: "Room", exact: true }).click();
      }
    },
  );
  await check(
    "Saved rename and theme changes update the doorway without breaking its link",
    async () => {
      const tag = tags[0];
      await invoke("save_tag", {
        input: {
          id: tag.id,
          name: "Renamed Room Collection",
          description: "",
          themeId: "romantic",
          overrides: {},
          pinned: true,
        },
      });
      await page.reload();
      await page.getByRole("button", { name: "Room", exact: true }).click();
      const door = page.getByRole("button", {
        name: "Enter Renamed Room Collection",
        exact: true,
      });
      await expect(door).toHaveAttribute("data-theme", "romantic");
      await door.click();
      await expect(page.locator(".tag-world")).toHaveAttribute(
        "data-theme",
        "romantic",
      );
      await expect(page.locator(".tag-world-footer")).toContainText(
        "15 people",
      );
    },
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
  console.error(error);
} finally {
  await writeFile(
    resolve("evidence/room-native.json"),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  if (child && !child.killed) child.kill();
}
