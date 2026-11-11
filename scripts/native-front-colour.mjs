import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const root = resolve(`test-data/front-colour-${Date.now()}`),
  port = 9373;
await mkdir(root, { recursive: true });
const report = { status: "PENDING", root, checks: [], errors: [] };
let child, browser, page;
const invoke = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
async function start(seed = false) {
  child = spawn(resolve("src-tauri/target/debug/organisation.exe"), [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      ORGANISATION_DATA_DIR: root,
      ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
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
}
async function stop() {
  await browser?.close();
  if (child?.exitCode === null) {
    const done = new Promise((r) => child.once("exit", r));
    child.kill();
    await done;
  }
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
    } catch (e) {
      if (e instanceof TypeError) return;
      throw e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Debugger did not stop");
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
const trigger = (name) =>
  page.getByRole("button", {
    name: `Change ${name} column colour`,
    exact: true,
  });
const panel = () => page.getByRole("dialog", { name: /column colour$/ });
const region = (name) => page.getByRole("region", { name, exact: true });
try {
  await start(true);
  await browser.contexts()[0].setOffline(true);
  const initial = await invoke("load_catalogue");
  await check(
    "All 36 swatches remain open and update only the chosen column immediately",
    async () => {
      await trigger("Blush").click();
      await expect(panel().locator(".column-palette-swatch")).toHaveCount(36);
      await panel()
        .getByRole("button", { name: "Mint #DDF1E5", exact: true })
        .click();
      await expect(region("Blush")).toHaveCSS(
        "background-color",
        "rgb(221, 241, 229)",
      );
      await expect(panel()).toBeVisible();
      await panel()
        .getByRole("button", { name: "Lavender #E9E0F5", exact: true })
        .click();
      await expect(region("Blush")).toHaveCSS(
        "background-color",
        "rgb(233, 224, 245)",
      );
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).sections.find(
              (s) => s.id === "blush",
            ).color,
        )
        .toBe("#E9E0F5");
      const saved = await invoke("load_catalogue");
      const otherSections = (sections) =>
        sections
          .filter((s) => s.id !== "blush")
          .map(({ updatedAt, ...s }) => s);
      assert.deepEqual(
        otherSections(saved.sections),
        otherSections(initial.sections),
      );
      await page.screenshot({ path: "evidence/front-colour-picker.png" });
    },
  );
  await check(
    "Custom colour input streams live changes; invalid hex cannot overwrite the saved colour",
    async () => {
      const native = panel().locator("input[type=color]");
      for (const hex of ["#112233", "#c6e6df", "#445566"]) {
        await native.evaluate((el, value) => {
          el.value = value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }, hex);
        await expect(region("Blush")).toHaveCSS(
          "background-color",
          `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`,
        );
      }
      await panel()
        .getByRole("textbox", { name: "Custom colour", exact: true })
        .fill("#aabbcc");
      await expect(region("Blush")).toHaveCSS(
        "background-color",
        "rgb(170, 187, 204)",
      );
      await panel()
        .getByRole("textbox", { name: "Custom colour", exact: true })
        .fill("#12");
      await panel()
        .getByRole("textbox", { name: "Custom colour", exact: true })
        .press("Enter");
      await expect(panel().getByRole("alert")).toBeVisible();
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).sections.find(
              (s) => s.id === "blush",
            ).color,
        )
        .toBe("#AABBCC");
      await page.keyboard.press("Escape");
      await expect(panel()).toHaveCount(0);
      await expect(trigger("Blush")).toBeFocused();
      await trigger("Blush").click();
      await expect(
        panel().getByRole("textbox", { name: "Custom colour", exact: true }),
      ).toHaveValue("#AABBCC");
      await expect(panel().getByRole("alert")).toHaveCount(0);
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "Section menu, keyboard access, outside dismissal and focus view work at desktop sizes",
    async () => {
      await page
        .getByRole("button", { name: "Section actions for Cream", exact: true })
        .click();
      await page
        .getByRole("menuitem", { name: "Change column colour", exact: true })
        .click();
      await expect(panel()).toHaveAttribute(
        "aria-label",
        "Cream column colour",
      );
      const cdp = await browser.contexts()[0].newCDPSession(page);
      for (const [width, height] of [
        [1180, 720],
        [1672, 941],
        [1920, 1080],
      ]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const box = await panel().boundingBox();
        assert.ok(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= width &&
            box.y + box.height <= height,
        );
      }
      await page
        .getByRole("heading", { name: "ORGANISATION", exact: true })
        .click();
      await expect(panel()).toHaveCount(0);
      await page.getByRole("button", { name: "Powder", exact: true }).click();
      await trigger("Powder").focus();
      await page.keyboard.press("Enter");
      await panel()
        .getByRole("button", { name: "Rosewater #F9E4E8", exact: true })
        .click();
      await expect(region("Powder")).toHaveCSS(
        "background-color",
        "rgb(249, 228, 232)",
      );
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "ALL", exact: true }).click();
      await trigger("Cream").click();
      await panel()
        .getByRole("button", { name: "Mint #DDF1E5", exact: true })
        .click();
      await panel()
        .getByRole("button", { name: "Close colour picker", exact: true })
        .click();
    },
  );
  await check(
    "Front page and Customise stay synchronized in both directions without changing portraits",
    async () => {
      await page
        .getByRole("button", { name: "Customise", exact: true })
        .click();
      for (const [name, hex] of [
        ["Blush", "#AABBCC"],
        ["Powder", "#F9E4E8"],
        ["Cream", "#DDF1E5"],
      ])
        await expect(
          page.getByRole("textbox", { name, exact: true }),
        ).toHaveValue(hex);
      await page
        .getByRole("textbox", { name: "Cream", exact: true })
        .fill("#FFEEDD");
      await page
        .getByRole("textbox", { name: "Cream", exact: true })
        .press("Enter");
      await page
        .getByRole("navigation", { name: "Application pages" })
        .getByRole("button", { name: "Portraits", exact: true })
        .click();
      await trigger("Cream").click();
      await expect(
        panel().getByRole("textbox", { name: "Custom colour", exact: true }),
      ).toHaveValue("#FFEEDD");
      await expect(region("Cream")).toHaveCSS(
        "background-color",
        "rgb(255, 238, 221)",
      );
      await page.keyboard.press("Escape");
      assert.deepEqual(
        (await invoke("load_catalogue")).portraits,
        initial.portraits,
      );
    },
  );
  await check(
    "Failed saves show an error and the next colour choice retries successfully",
    async () => {
      const db = new DatabaseSync(join(root, "catalogue.sqlite3"));
      db.exec(
        "CREATE TRIGGER fail_column_colour BEFORE UPDATE ON sections BEGIN SELECT RAISE(ABORT, 'Simulated colour failure'); END;",
      );
      try {
        await trigger("Blush").click();
        await panel()
          .getByRole("button", { name: "Mint #DDF1E5", exact: true })
          .click();
        await expect(page.locator(".toast")).toContainText(
          "could not be saved",
        );
        assert.equal(
          (await invoke("load_catalogue")).sections.find(
            (s) => s.id === "blush",
          ).color,
          "#AABBCC",
        );
      } finally {
        db.exec("DROP TRIGGER fail_column_colour");
        db.close();
      }
      await panel()
        .getByRole("button", { name: "Mint #DDF1E5", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).sections.find(
              (s) => s.id === "blush",
            ).color,
        )
        .toBe("#DDF1E5");
      await panel()
        .getByRole("textbox", { name: "Custom colour", exact: true })
        .fill("#AABBCC");
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).sections.find(
              (s) => s.id === "blush",
            ).color,
        )
        .toBe("#AABBCC");
      await page.keyboard.press("Escape");
    },
  );
  await check(
    "All three colours survive a full process restart offline",
    async () => {
      await expect
        .poll(
          async () =>
            (await invoke("load_catalogue")).sections.find(
              (s) => s.id === "cream",
            ).color,
        )
        .toBe("#FFEEDD");
      await stop();
      await start();
      await browser.contexts()[0].setOffline(true);
      const saved = await invoke("load_catalogue");
      for (const [id, hex] of [
        ["blush", "#AABBCC"],
        ["powder", "#F9E4E8"],
        ["cream", "#FFEEDD"],
      ])
        assert.equal(saved.sections.find((s) => s.id === id).color, hex);
      assert.deepEqual(saved.portraits, initial.portraits);
      await trigger("Blush").click();
      await expect(
        panel().getByRole("textbox", { name: "Custom colour", exact: true }),
      ).toHaveValue("#AABBCC");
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
  await stop();
  await writeFile(
    "evidence/front-colour-native.json",
    JSON.stringify(report, null, 2),
  );
}
