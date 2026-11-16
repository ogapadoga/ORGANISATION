import { polishChecks } from "./tags-polish-checks.mjs";
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const phase =
  process.argv.find((a) => a.startsWith("--phase="))?.split("=")[1] ??
  "foundation";
const root = resolve(`test-data/tags-${phase}-${Date.now()}`);
await mkdir(root, { recursive: true });
const report = { status: "PENDING", phase, root, checks: [], errors: [] };
let browser, page, child;
let launchCount = 0;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function launch() {
  const port = 9354 + launchCount++;
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ...(launchCount === 1
        ? { ORGANISATION_SEED: phase === "polish" ? "10000" : "1000" }
        : {}),
      WEBVIEW2_USER_DATA_FOLDER: join(root, `webview-${launchCount}`),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  page = browser.contexts()[0].pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 10000 })
    .catch(async (e) => {
      console.log(await page.locator("body").innerText());
      throw e;
    });
  page.on("pageerror", (e) => report.errors.push(String(e)));
}
async function stop() {
  await browser?.close();
  if (child && child.exitCode === null && !child.killed) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
const input = (name, themeId = "minimal") => ({
  id: null,
  name,
  description: "A collection across original colour columns",
  themeId,
  overrides: {},
  pinned: false,
});
try {
  await launch();
  const before = await invoke("load_catalogue");
  const originals = before.portraits.map(({ tagIds, ...p }) => p);
  let tagIds = [];
  await check(
    "Stable tags and many-to-many memberships gather 120 people across all three columns",
    async () => {
      for (let i = 0; i < 12; i++)
        tagIds.push(
          await invoke("save_tag", {
            input: input(i === 0 ? "Wiccan" : `Collection ${i}`),
          }),
        );
      const ids = before.sections.flatMap((s) =>
        before.portraits
          .filter((p) => p.sectionId === s.id)
          .slice(0, 40)
          .map((p) => p.id),
      );
      await invoke("assign_tags", {
        portraitIds: ids,
        tagIds: [tagIds[0]],
        mode: "add",
      });
      await invoke("assign_tags", {
        portraitIds: [ids[0]],
        tagIds,
        mode: "add",
      });
      const data = await invoke("load_catalogue");
      assert.equal(
        data.portraits.filter((p) => p.tagIds.includes(tagIds[0])).length,
        120,
      );
      assert.equal(
        data.portraits.find((p) => p.id === ids[0]).tagIds.length,
        12,
      );
      assert.deepEqual(
        data.portraits.map(({ tagIds, ...p }) => p),
        originals,
      );
    },
  );
  await page.reload();
  await page.getByRole("button", { name: "Collections", exact: true }).click();
  await check(
    "Neutral Collections Hub creates and searches an empty tag",
    async () => {
      await page
        .getByRole("button", { name: "+ Add tag", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Create collection",
        exact: true,
      });
      await modal.getByLabel("Tag name").fill("Empty collection");
      await modal
        .getByRole("button", { name: "Create collection", exact: true })
        .click();
      await expect(modal).toHaveCount(0);
      await page.getByLabel("Search all collections").fill("Empty collection");
      await expect(page.locator(".tag-hub-card")).toHaveCount(1);
      await page
        .getByRole("button", { name: "Open Empty collection", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "No people currently use this collection" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "← Collections", exact: true }).click();
    },
  );
  await check(
    "Dynamic tag page filters source columns without moving original people",
    async () => {
      await page
        .getByRole("button", { name: "Open Wiccan", exact: true })
        .click();
      await expect(page.locator(".tag-world-footer")).toContainText(
        "120 people",
      );
      await page
        .getByLabel("Source column", { exact: true })
        .selectOption("cream");
      await expect(page.locator(".tag-world-footer")).toContainText("40 shown");
      await page.getByLabel("Source column", { exact: true }).selectOption("");
      await page.getByLabel("Search collection people").fill("NOT A PERSON");
      await expect(
        page.getByRole("heading", { name: "No people match these filters" }),
      ).toBeVisible();
      await page.getByLabel("Search collection people").fill("");
    },
  );
  await check(
    "Card tag editor removes one membership and updates the collection immediately",
    async () => {
      const first = page.locator(".tag-people-grid .portrait").first();
      const name = await first.getAttribute("aria-label");
      await first.hover();
      await first
        .getByRole("button", { name: `Manage collections for ${name}`, exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Manage collections",
        exact: true,
      });
      await modal.getByLabel("Wiccan", { exact: true }).uncheck();
      await modal.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(modal).toHaveCount(0);
      await expect(page.locator(".tag-world-footer")).toContainText(
        "119 people",
      );
    },
  );
  await check(
    "Tag edit and rename retain identity; deletion only removes membership",
    async () => {
      const old = (await invoke("load_tags")).tags.find(
        (t) => t.id === tagIds[0],
      );
      await invoke("save_tag", { input: { ...old, name: "Witchy / Wiccan" } });
      assert.equal(
        (await invoke("load_tags")).memberships.filter(
          (m) => m.tagId === old.id,
        ).length,
        119,
      );
      await invoke("delete_tag", { id: tagIds[1] });
      const after = await invoke("load_catalogue");
      assert.deepEqual(
        after.portraits.map(({ tagIds, ...p }) => p),
        originals,
      );
      assert.equal(after.tags.tags.length, 12);
    },
  );
  await check(
    "Tags, membership and original columns survive a full native restart",
    async () => {
      const saved = await invoke("load_tags");
      await stop();
      await new Promise((r) => setTimeout(r, 1200));
      await launch();
      assert.deepEqual(await invoke("load_tags"), saved);
      const after = await invoke("load_catalogue");
      assert.deepEqual(
        after.portraits.map(({ tagIds, ...p }) => p),
        originals,
      );
    },
  );
  if (phase !== "foundation") {
    const themes =
      phase === "five"
        ? ["lunar", "crimson", "editorial", "corporate", "minimal"]
        : [
            "lunar",
            "crimson",
            "editorial",
            "corporate",
            "minimal",
            "gothic",
            "celestial",
            "romantic",
            "vault",
            "earth",
          ];
    const snapshot = await invoke("load_catalogue");
    const members = snapshot.sections.flatMap((s) =>
      snapshot.portraits.filter((p) => p.sectionId === s.id).slice(0, 40),
    );
    for (let i = 0; i < 24; i++) {
      const p = [...members].sort((a, b) =>
        a.displayName.localeCompare(b.displayName),
      )[i];
      await invoke("save_portrait", {
        input: {
          id: p.id,
          sectionId: p.sectionId,
          displayName: p.displayName,
          notes: p.notes,
          linkedFolderPath: p.linkedFolderPath,
        },
        thumbnailSource: resolve(
          `demo/portraits/${String(i + 1).padStart(3, "0")}.jpg`,
        ),
      });
    }
    for (const themeId of themes) {
      const id = await invoke("save_tag", {
        input: input(`World ${themeId}`, themeId),
      });
      await invoke("assign_tags", {
        portraitIds: members.map((p) => p.id),
        tagIds: [id],
        mode: "add",
      });
    }
    await page.reload();
    await page.getByRole("button", { name: "Collections", exact: true }).click();
    const session = await browser.contexts()[0].newCDPSession(page);
    await check(
      `${themes.length} themes render distinct worlds and stay usable at desktop widths`,
      async () => {
        const layouts = [];
        for (const theme of themes) {
          await page
            .getByRole("button", { name: `Open World ${theme}`, exact: true })
            .click();
          await expect(page.locator(".tag-world")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await expect(page.locator(".tag-world-footer")).toContainText(
            "120 people",
          );
          const styling = await page.locator(".tag-world").evaluate((el) => {
            const s = getComputedStyle(el);
            const sample = document.createElement("span");
            sample.style.color = s.getPropertyValue("--tag-background");
            el.append(sample);
            const expected = getComputedStyle(sample).color;
            sample.remove();
            return {
              background: s.backgroundColor,
              expected,
              name: getComputedStyle(el.querySelector(".portrait")).color,
              text: s.color,
            };
          });
          assert.equal(
            styling.background,
            styling.expected,
            theme + " background",
          );
          assert.equal(styling.name, styling.text, theme + " readable names");
          layouts.push(
            await page
              .locator(".tag-world")
              .evaluate((el) => ({
                header: el.dataset.header,
                frame: el.dataset.frame,
              })),
          );
          for (const width of [1180, 1672, 1920]) {
            await session.send("Emulation.setDeviceMetricsOverride", {
              width,
              height: width === 1180 ? 720 : 940,
              deviceScaleFactor: 1,
              mobile: false,
            });
            await page.waitForTimeout(100);
            assert.ok(
              await page
                .locator(".tag-world")
                .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            );
            const grid = await page.locator(".tag-people-scroll").boundingBox();
            assert.ok(
              grid.height > 160,
              JSON.stringify({ theme, width, grid }),
            );
          }
          await session.send("Emulation.setDeviceMetricsOverride", {
            width: 1672,
            height: 940,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: resolve(`evidence/tags-theme-${theme}.png`),
          });
          await page
            .getByRole("button", { name: "← Collections", exact: true })
            .click();
        }
        assert.equal(new Set(layouts.slice(0, 5).map((v) => v.header)).size, 5);
        assert.equal(new Set(layouts.slice(0, 5).map((v) => v.frame)).size, 5);
      },
    );
    await session.detach();
  } else await page.getByRole("button", { name: "Collections", exact: true }).click();
  if (phase === "polish") {
    await polishChecks({ page, browser, invoke, check, root });
    await check(
      "All theme customizations, presets, pins, order, memberships and view preferences survive restart",
      async () => {
        const tags = await invoke("load_tags"),
          catalogue = await invoke("load_catalogue");
        await stop();
        await new Promise((r) => setTimeout(r, 1200));
        await launch();
        assert.deepEqual(await invoke("load_tags"), tags);
        assert.deepEqual(
          (await invoke("load_catalogue")).settings,
          catalogue.settings,
        );
        await page.getByRole("button", { name: "Collections", exact: true }).click();
      },
    );
  }
  await page.screenshot({ path: resolve(`evidence/tags-${phase}.png`) });
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = String(error.stack ?? error);
  console.error(report.error);
  if (page) {
    await page
      .screenshot({ path: resolve("evidence/tags-failure.png") })
      .catch(() => {});
    report.body = await page
      .locator("body")
      .innerText()
      .catch(() => "");
  }
  process.exitCode = 1;
} finally {
  await stop();
  await writeFile(
    resolve(`evidence/tags-${phase}.json`),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(report.status);
}
