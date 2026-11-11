import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(`test-data/unlinked-cue-${Date.now()}`);
const port = 9677;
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
const photo = (id) => page.locator(`[data-photo-id="${id}"]`);
const red = async (locator, expected) => {
  if (expected) {
    await expect(locator).toHaveAttribute("data-folder-unlinked", "true");
    await expect(locator.locator(".folder-link-cue")).toHaveCount(1);
    await expect.poll(() =>
      locator.evaluate((el) => getComputedStyle(el).borderColor),
    ).toBe("rgb(223, 68, 68)");
  } else {
    await expect(locator).not.toHaveAttribute("data-folder-unlinked");
    await expect(locator.locator(".folder-link-cue")).toHaveCount(0);
  }
};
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
      ORGANISATION_SEED: "50",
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
  const people = (await snapshot()).portraits.slice(0, 3);
  const [unlinked, linked, unavailable] = people;
  const folder = join(root, "Linked user files Ω");
  await mkdir(folder);
  await writeFile(join(folder, "KEEP.txt"), "preserve user files");
  const save = (p, path) =>
    invoke("save_portrait", {
      input: {
        id: p.id,
        sectionId: p.sectionId,
        displayName: p.displayName,
        notes: p.notes,
        linkedFolderPath: path,
      },
      thumbnailSource: null,
    });
  await save(unlinked, null);
  await save(linked, folder);
  await save(unavailable, join(root, "Offline drive"));
  await invoke("save_portrait_image_bytes", {
    input: {
      id: unlinked.id,
      sectionId: unlinked.sectionId,
      displayName: unlinked.displayName,
      notes: unlinked.notes,
      linkedFolderPath: null,
    },
    bytes: Array.from(await readFile("demo/portraits/001.jpg")),
  });
  const tagId = await invoke("save_tag", {
    input: {
      id: null,
      name: "Cue theme test",
      description: "",
      themeId: "lunar",
      overrides: {},
      pinned: false,
    },
  });
  // Tag membership is separate from the folder state.
  await invoke("assign_tags", {
    portraitIds: people.map((p) => p.id),
    tagIds: [tagId],
    mode: "add",
  });
  await reload();
  await check(
    "Only unlinked portraits get a 1px red border and side fades",
    async () => {
      await red(photo(unlinked.id), true);
      await red(photo(linked.id), false);
      await red(photo(unavailable.id), false);
      const cue = photo(unlinked.id).locator(".folder-link-cue");
      const style = await cue.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          gradient: s.backgroundImage,
          events: s.pointerEvents,
          z: s.zIndex,
        };
      });
      assert.ok(style.gradient.includes("linear-gradient"));
      assert.equal(style.events, "none");
      assert.equal(style.z, "2");
      await page.screenshot({ path: "evidence/unlinked-cue-light.png" });
    },
  );
  await check(
    "Hover and selection preserve the red border and all actions remain clickable",
    async () => {
      await photo(unlinked.id).hover();
      await red(photo(unlinked.id), true);
      await photo(unlinked.id).click();
      await page
        .getByRole("dialog", { name: "Portrait profile", exact: true })
        .waitFor();
      await page.keyboard.press("Escape");
      await red(photo(unlinked.id), true);
      const menu = page.getByRole("button", {
        name: `Actions for ${unlinked.displayName}`,
        exact: true,
      });
      await menu.click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Dark mode keeps the cue visible without filtering the photo",
    async () => {
      await page
        .getByRole("switch", { name: "Dark mode", exact: true })
        .click();
      await red(photo(unlinked.id), true);
      assert.equal(
        await photo(unlinked.id)
          .locator("img")
          .evaluate((el) => getComputedStyle(el).filter),
        "none",
      );
      await page.screenshot({ path: "evidence/unlinked-cue-dark.png" });
    },
  );
  await check(
    "Collection themes show the same linked/unlinked distinction",
    async () => {
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page
        .getByRole("button", { name: "Enter Cue theme test", exact: true })
        .click();
      await red(
        page.locator(`.tag-world [data-photo-id="${unlinked.id}"]`),
        true,
      );
      await red(
        page.locator(`.tag-world [data-photo-id="${linked.id}"]`),
        false,
      );
      await page.screenshot({ path: "evidence/unlinked-cue-collection.png" });
      await reload();
    },
  );
  await check(
    "Named links count as linked; removing the last link updates the open gallery",
    async () => {
      await invoke("power_edit", {
        action: {
          kind: "link",
          id: null,
          portraitId: unlinked.id,
          label: "Source",
          path: folder,
        },
      });
      // Opening the profile refreshes the shared data through a real app action.
      await reload();
      await red(photo(unlinked.id), false);
      const link = (await invoke("power_load")).portrait_links.find(
        (l) => l.portrait_id === unlinked.id,
      );
      await photo(unlinked.id).click();
      const dialog = page.getByRole("dialog", {
        name: "Portrait profile",
        exact: true,
      });
      await dialog.waitFor();
      await dialog
        .getByRole("button", { name: "Remove link", exact: true })
        .click();
      await dialog.getByRole("button", { name: "Yes", exact: true }).click();
      await expect
        .poll(async () =>
          (await invoke("power_load")).portrait_links.some(
            (l) => l.id === link.id,
          ),
        )
        .toBe(false);
      await page.keyboard.press("Escape");
      await red(photo(unlinked.id), true);
    },
  );
  await check(
    "Studio rosters share the same cue, and saved main links remove it",
    async () => {
      await invoke("power_edit", {
        action: { kind: "project", id: null, name: "Cue project", notes: "" },
      });
      const project = (await invoke("power_load")).projects.find(
        (p) => p.name === "Cue project",
      );
      await invoke("power_edit", {
        action: {
          kind: "members",
          projectId: project.id,
          ids: people.map((p) => p.id),
        },
      });
      await reload();
      await page.keyboard.press("Control+k");
      await page
        .getByRole("textbox", { name: "Search commands and portraits" })
      .fill("Project workspaces");
      await page
      .getByRole("button", { name: "Action · Project workspaces", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Current project" })
        .selectOption(project.id);
      await red(
        page
          .getByRole("button", {
            name: `Profile ${unlinked.displayName}`,
            exact: true,
          })
          .locator(".power-roster-photo"),
        true,
      );
      await red(
        page
          .getByRole("button", {
            name: `Profile ${linked.displayName}`,
            exact: true,
          })
          .locator(".power-roster-photo"),
        false,
      );
      await save(unlinked, folder);
      await reload();
      await red(photo(unlinked.id), false);
      assert.equal(
        await readFile(join(folder, "KEEP.txt"), "utf8"),
        "preserve user files",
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
      .screenshot({ path: "evidence/unlinked-cue-failure.png" })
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
    "evidence/unlinked-cue-native.json",
    JSON.stringify(report, null, 2),
  );
}
