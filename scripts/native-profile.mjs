import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(`test-data/profile-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let browser, child, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function check(name, fn) {
  await fn();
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
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9365",
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9365/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9365");
  const context = browser.contexts()[0];
  page = context.pages()[0];
  page.on("pageerror", (e) => report.errors.push(String(e)));
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  await context.setOffline(true);
  const initial = await invoke("load_catalogue");
  report.doubleClickInterval = initial.doubleClickInterval;
  assert.ok(
    initial.doubleClickInterval > 0 && initial.doubleClickInterval <= 5000,
  );
  const person = initial.portraits[0];
  const folder = join(root, "Profile folder O'Neil 空间");
  await mkdir(folder);
  await writeFile(join(folder, "preserve.txt"), "Original user file");
  await invoke("save_portrait", {
    input: { ...person, linkedFolderPath: folder },
    thumbnailSource: resolve("demo/portraits/001.jpg"),
  });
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
        themeId,
        description: "",
        overrides: {},
        pinned: false,
      },
    });
    await invoke("assign_tags", {
      portraitIds: [person.id],
      tagIds: [id],
      mode: "add",
    });
    tags.push({ id, name, themeId });
  }
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  const snapshot = await invoke("load_catalogue");
  const card = () =>
    page.getByRole("option", { name: person.displayName, exact: true });
  const profile = () =>
    page.getByRole("dialog", { name: "Portrait profile", exact: true });
  const close = () =>
    profile()
      .getByRole("button", { name: "Close profile", exact: true })
      .click();
  const settle = () => page.waitForTimeout(initial.doubleClickInterval + 150);
  await check(
    "Single click selects then opens the correct saved photo, name and all ten tags",
    async () => {
      await card()
        .locator(".portrait-photo")
        .click({ position: { x: 35, y: 35 } });
      await expect(card()).toHaveAttribute("aria-selected", "true");
      await expect(profile()).toBeVisible();
      await expect(
        profile().getByRole("heading", {
          name: person.displayName,
          exact: true,
        }),
      ).toBeVisible();
      await expect(profile().locator(".profile-tag-list button")).toHaveCount(
        10,
      );
      await expect
        .poll(() =>
          profile()
            .locator("img")
            .evaluate((img) => img.complete && img.naturalWidth > 0),
        )
        .toBe(true);
      const image = await profile()
        .locator("img")
        .evaluate((img) => ({
          src: img.src,
          fit: getComputedStyle(img).objectFit,
        }));
      assert.equal(image.fit, "contain");
      assert.equal(image.src, await card().locator("img").getAttribute("src"));
      await page.screenshot({ path: resolve("evidence/profile-native.png") });
      await page.keyboard.press("Escape");
      await expect(profile()).toHaveCount(0);
      await expect(card()).toBeFocused();
    },
  );
  await check(
    "Keyboard Enter opens immediately, Space selects, and popup traps focus",
    async () => {
      await card().focus();
      await page.keyboard.press("Space");
      await settle();
      await expect(profile()).toHaveCount(0);
      await page.keyboard.press("Enter");
      await expect(profile()).toBeVisible();
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press("Tab");
        assert.ok(
          await profile().evaluate((el) => el.contains(document.activeElement)),
        );
      }
      await close();
    },
  );
  await check(
    "All themed pages open profiles and clickable tags retain the Room return route",
    async () => {
      await page.getByRole("button", { name: "Room", exact: true }).click();
      for (const tag of tags) {
        await page
          .getByRole("button", { name: `Enter ${tag.name}`, exact: true })
          .click();
        await card()
          .locator(".portrait-photo")
          .click({ position: { x: 35, y: 35 } });
        await expect(profile()).toBeVisible();
        await profile()
          .getByRole("button", {
            name: "Open Minimal Monochrome collection",
            exact: true,
          })
          .click();
        await expect(profile()).toHaveCount(0);
        await expect(page.locator(".tag-world")).toHaveAttribute(
          "data-theme",
          "minimal",
        );
        await page
          .getByRole("button", { name: "← Back to Room", exact: true })
          .click();
      }
      await page
        .getByRole("navigation", { name: "Room navigation" })
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
    },
  );
  await check(
    "Double click and folder icon still open the real folder without a profile",
    async () => {
      const before = (await invoke("load_catalogue")).portraits.find(
        (p) => p.id === person.id,
      ).lastOpenedAt;
      await card()
        .locator(".portrait-photo")
        .dblclick({ position: { x: 35, y: 35 } });
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).portraits.find(
              (p) => p.id === person.id,
            ).lastOpenedAt,
        )
        .not.toBe(before);
      await settle();
      await expect(profile()).toHaveCount(0);
      await card()
        .getByRole("button", {
          name: `Open folder for ${person.displayName}`,
          exact: true,
        })
        .click();
      await settle();
      await expect(profile()).toHaveCount(0);
      assert.equal(
        await readFile(join(folder, "preserve.txt"), "utf8"),
        "Original user file",
      );
    },
  );
  await check(
    "Rapid navigation and context menu cancel a pending profile",
    async () => {
      await card()
        .locator(".portrait-photo")
        .click({ position: { x: 35, y: 35 } });
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await settle();
      await expect(profile()).toHaveCount(0);
      await page
        .getByRole("navigation", { name: "Room navigation" })
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await card().click({ button: "right" });
      await settle();
      await expect(profile()).toHaveCount(0);
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Photo and Name modes retain hover/editing behaviour without opening profiles",
    async () => {
      await page
        .getByRole("button", { name: "Photo Installation Mode", exact: true })
        .click();
      await card()
        .locator(".portrait-photo")
        .click({ position: { x: 35, y: 35 } });
      await settle();
      await expect(profile()).toHaveCount(0);
      await expect(card().locator(".portrait-photo")).toHaveAttribute(
        "data-photo-highlight",
        "true",
      );
      await page
        .getByRole("button", { name: "Name Editing Mode", exact: true })
        .click();
      await card().locator(".editable-name").hover();
      await expect(
        page.getByRole("textbox", {
          name: `Edit name for ${person.displayName}`,
          exact: true,
        }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Name Editing Mode", exact: true })
        .click();
    },
  );
  await check(
    "Empty and broken images have a clean fallback; untagged profiles show an empty state",
    async () => {
      const other = initial.portraits[3];
      await page
        .getByRole("textbox", { name: "Search portraits", exact: true })
        .fill(other.displayName);
      await page
        .getByRole("option", { name: other.displayName, exact: true })
        .click();
      await expect(profile()).toBeVisible();
      await expect(
        profile().getByText("No tags assigned yet.", { exact: true }),
      ).toBeVisible();
      await close();
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await card().focus();
      await page.keyboard.press("Enter");
      await profile()
        .locator("img")
        .evaluate((img) => img.dispatchEvent(new Event("error")));
      await expect(
        profile().getByRole("img", {
          name: `No photo for ${person.displayName}`,
          exact: true,
        }),
      ).toBeVisible();
      await close();
    },
  );
  await check(
    "Profiles fit minimum and large windows; opening and closing preserves scroll",
    async () => {
      const cdp = await context.newCDPSession(page);
      for (const [width, height] of [
        [1180, 720],
        [1920, 1080],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await card().focus();
        await page.keyboard.press("Enter");
        const bounds = await profile().evaluate((el) => {
          const r = el.getBoundingClientRect();
          return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: innerWidth,
            height: innerHeight,
            overflow: el.scrollWidth > el.clientWidth,
          };
        });
        assert.ok(
          bounds.left >= 0 &&
            bounds.top >= 0 &&
            bounds.right <= bounds.width &&
            bounds.bottom <= bounds.height &&
            !bounds.overflow,
        );
        await close();
      }
      const scroll = page
        .getByRole("region", { name: "Blush", exact: true })
        .locator(".section-scroll");
      await scroll.evaluate((el) => (el.scrollTop = 600));
      await page.waitForTimeout(150);
      const visible = page
        .getByRole("region", { name: "Blush", exact: true })
        .getByRole("option")
        .filter({ visible: true });
      const target = await visible.all();
      const scrollBox = await scroll.boundingBox();
      let clicked = false;
      for (const item of target) {
        const box = await item.boundingBox();
        if (
          box &&
          box.y > scrollBox.y &&
          box.y + box.height < scrollBox.y + scrollBox.height
        ) {
          await item.click({ position: { x: 35, y: 35 } });
          clicked = true;
          break;
        }
      }
      assert.ok(clicked);
      const before = await scroll.evaluate((el) => el.scrollTop);
      await expect(profile()).toBeVisible();
      await close();
      assert.equal(await scroll.evaluate((el) => el.scrollTop), before);
    },
  );
  await check("Profile browsing preserves original data and tags", async () => {
    const after = await invoke("load_catalogue");
    const stable = (rows) =>
      rows.map(({ lastOpenedAt, lastFolderStatus, ...row }) => row);
    assert.deepEqual(stable(after.portraits), stable(snapshot.portraits));
    assert.deepEqual(after.tags, snapshot.tags);
    assert.deepEqual(after.settings, snapshot.settings);
    assert.deepEqual(after.sections, snapshot.sections);
  });
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
  console.error(error);
} finally {
  await writeFile(
    resolve("evidence/profile-native.json"),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  if (child && !child.killed) child.kill();
}
