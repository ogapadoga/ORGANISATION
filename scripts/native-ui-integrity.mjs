import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import {
  browserSession,
  verificationSession,
  verifyPage,
} from "./verification-session.mjs";

const session = await verificationSession("ui-integrity");
const { env, endpoint, marker } = await browserSession(session.env);
const child = spawn(session.exe, [], {
  env,
  windowsHide: true,
  stdio: "ignore",
});
const report = { checks: [], errors: [], views: [] };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let browser;
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(endpoint + "/json/version")).ok) break;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await pause(200);
  }
  browser = await chromium.connectOverCDP(endpoint);
  const page = browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
  page.on("pageerror", (error) => report.errors.push(String(error)));
  const rail = page.getByRole("complementary", { name: "Main navigation" });
  await page.setViewportSize({ width: 1180, height: 720 });
  const cdp = await browser.contexts()[0].newCDPSession(page);
  const geometry = async (label) => {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const result = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          right: r.right,
          bottom: r.bottom,
        };
      };
      return {
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
        documentOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        overlays: [
          ...document.querySelectorAll(
            "dialog[open], [popover]:popover-open, .v2-tool-menu[open] .v2-tool-popover, .context-menu",
          ),
        ].map((el) => ({
          name: el.getAttribute("aria-label") || el.className,
          ...rect(el),
        })),
      };
    });
    report.views.push({ label, ...result });
    for (const box of result.overlays)
      if (
        box.x < -1 ||
        box.y < -1 ||
        box.right > result.width + 1 ||
        box.bottom > result.height + 1
      )
        report.checks.push({ defect: "overlay outside viewport", label, box });
    if (result.documentOverflow)
      report.checks.push({ defect: "document overflow", label });
  };
  for (const theme of ["light", "dark"]) {
    if (theme === "dark")
      await page.getByRole("switch", { name: "Dark mode" }).click();
    for (const [width, height] of [
      [1180, 720],
      [1520, 940],
    ]) {
      for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: scale,
          mobile: false,
        });
        const prefix = `${theme}-${width}-${scale}`;
        for (const name of [
          "Catalogue",
          "Collections",
          "Boards",
          "Studio",
          "Feedback",
          "Backups & recovery",
          "Appearance",
          "Director's Desk",
          "Notes",
        ]) {
          await rail
            .getByRole("button", {
              name: name.startsWith("Director") ? /Director/ : name,
              exact: true,
            })
            .click();
          await geometry(`${prefix}-${name}`);
          if (scale === 1)
            await page.screenshot({
              path: join(
                session.output,
                `${prefix}-${name.replace(/[^a-z]/gi, "-")}.png`,
              ),
            });
          if (name === "Notes" || name === "Director's Desk")
            await page.keyboard.press("Escape");
        }
        await rail
          .getByRole("button", { name: "Catalogue", exact: true })
          .click();
        await page.locator(".v2-tool-menu summary").click();
        await geometry(`${prefix}-tools`);
        await page.keyboard.press("Escape");
        await page
          .getByRole("button", { name: "Add portrait", exact: true })
          .click();
        await geometry(`${prefix}-add`);
        await expect(
          page.getByRole("textbox", { name: "Name", exact: true }),
        ).toBeFocused();
        await page.keyboard.press("Escape");
        await page.locator(".section-menu-button").first().click();
        const contrast = await page
          .locator(".column-menu:popover-open")
          .evaluate((el) => {
            const luminance = (value) => {
              const rgb = value
                .match(/[0-9.]+/g)
                .slice(0, 3)
                .map(Number)
                .map((v) => {
                  v /= 255;
                  return v <= 0.04045
                    ? v / 12.92
                    : ((v + 0.055) / 1.055) ** 2.4;
                });
              return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
            };
            const ink = luminance(
              getComputedStyle(el.querySelector("label")).color,
            );
            const background = luminance(getComputedStyle(el).backgroundColor);
            return (
              (Math.max(ink, background) + 0.05) /
              (Math.min(ink, background) + 0.05)
            );
          });
        assert.ok(
          contrast >= 4.5,
          `${prefix} column option label contrast ${contrast}`,
        );
        await geometry(`${prefix}-column-menu`);
        if (scale === 1)
          await page.screenshot({
            path: join(session.output, `${prefix}-column-menu.png`),
          });
        await page.keyboard.press("Escape");
        await page.keyboard.press("Control+k");
        await geometry(`${prefix}-palette`);
        await page.keyboard.press("Escape");
      }
    }
  }
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1520,
    height: 940,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page
    .getByRole("button", { name: "Section actions for Cream", exact: true })
    .click();
  await geometry("column-before-resize");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1180,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await geometry("column-after-resize");
  await page.screenshot({
    path: join(session.output, "column-after-resize.png"),
  });
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Change Cream column colour", exact: true })
    .click();
  await page.locator(".catalogue").evaluate((el) => {
    el.scrollLeft += 120;
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const colour = await page.evaluate(() => {
    const panel = document
      .querySelector(".front-column-colour")
      .getBoundingClientRect();
    const anchor = document
      .querySelector('[aria-label="Change Cream column colour"]')
      .getBoundingClientRect();
    return {
      left: panel.left,
      expected: Math.max(
        8,
        Math.min(anchor.left, innerWidth - panel.width - 8),
      ),
    };
  });
  assert.ok(
    Math.abs(colour.left - colour.expected) < 1,
    "Colour picker follows its scrolled anchor",
  );
  await geometry("colour-after-scroll");
  await page.screenshot({
    path: join(session.output, "colour-after-scroll.png"),
  });
  await page.keyboard.press("Escape");
  assert.deepEqual(report.errors, []);
  assert.deepEqual(
    report.checks,
    [],
    "No out-of-bounds overlays or root overflow",
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await writeFile(
    join(session.output, "report.json"),
    JSON.stringify(report, null, 2),
  );
  if (child.exitCode === null) {
    await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `(Get-Process -Id ${child.pid}).CloseMainWindow() | Out-Null`,
      ],
      { windowsHide: true },
    );
    for (let i = 0; i < 100 && child.exitCode === null; i++) await pause(150);
  }
  await browser?.close();
}
console.log(JSON.stringify(report, null, 2));
