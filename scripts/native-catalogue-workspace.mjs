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

const session = await verificationSession("catalogue-workspace");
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
  for (const [width, height] of [
    [1520, 940],
    [1180, 720],
    [1000, 700],
  ]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await page.getByRole("heading", { name: "Portrait catalogue." }).waitFor();
    await pause(500);
    // The Navigator starts collapsed; an explicit open is saved, so close it
    // again before checking the launcher at each size.
    const hide = page.getByRole("button", { name: "Hide Navigator" });
    if (await hide.isVisible()) await hide.click();
    await expect(
      page.getByRole("button", { name: "Open Navigator" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Reset view", exact: true }).click();
    await pause(500);
    const geometry = await page.locator(".catalogue").evaluate((el) => {
      const viewport = el.getBoundingClientRect(),
        plane = el.querySelector(".catalogue-plane").getBoundingClientRect();
      return {
        width: el.clientWidth,
        height: el.clientHeight,
        left: plane.left - viewport.left,
        top: plane.top - viewport.top,
        right: plane.right - viewport.left,
        toolbar: document
          .querySelector(".catalogue-controls")
          .getBoundingClientRect().height,
        header: document
          .querySelector(".catalogue-header")
          .getBoundingClientRect().height,
        scale: Number(el.dataset.zoomScale),
        nameSize:
          parseFloat(
            getComputedStyle(el.querySelector(".portrait-name")).fontSize,
          ) * Number(el.dataset.zoomScale),
      };
    });
    assert.ok(
      Math.abs(geometry.left - 16) < 1 && Math.abs(geometry.top - 16) < 1,
      JSON.stringify(geometry),
    );
    assert.ok(geometry.right <= geometry.width - 15, JSON.stringify(geometry));
    assert.ok(
      geometry.header <= 66 && geometry.toolbar <= 52,
      JSON.stringify(geometry),
    );
    assert.ok(geometry.nameSize >= 11.99, JSON.stringify(geometry));
    report.views.push({
      windowWidth: width,
      windowHeight: height,
      ...geometry,
    });
    for (const theme of ["light", "dark"]) {
      if (theme === "dark")
        await page.getByRole("switch", { name: "Dark mode" }).click();
      await pause(300);
      const canvas = page.getByRole("main", { name: "Portrait canvas" });
      await canvas.click({ position: { x: 8, y: 8 } });
      await expect(canvas).toBeFocused();
      await expect(canvas).toHaveCSS("outline-style", "none");
      await page.locator(".v2-tool-menu summary").focus();
      await page.keyboard.press("Tab");
      await expect(canvas).toBeFocused();
      await expect(canvas).toHaveCSS("outline-style", "solid");
      const ringWidth = await canvas.evaluate((el) =>
        parseFloat(getComputedStyle(el).outlineWidth),
      );
      assert.ok(
        ringWidth > 0 && ringWidth <= 1,
        `Keyboard ring: ${ringWidth}px`,
      );
      await canvas.click({ position: { x: 8, y: 8 } });
      await expect(canvas).toHaveCSS("outline-style", "none");
      await page.screenshot({
        path: join(session.output, `${theme}-${width}.png`),
      });
    }
    await page.getByRole("switch", { name: "Dark mode" }).click();
    await page.getByRole("button", { name: "Open Navigator" }).click();
    const nav = await page
      .getByRole("complementary", { name: "Canvas Navigator" })
      .boundingBox();
    assert.ok(
      nav && nav.width * nav.height <= geometry.width * geometry.height * 0.2,
    );
  }
  report.checks.push(
    "Compact header and single toolbar row, 16px reset inset, full section width, 12px names and Navigator <=20% at all three sizes in both themes",
  );
  const tools = page.locator(".v2-tool-menu summary");
  await tools.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Select portraits", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Select portraits", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await expect(page.locator(".v2-tool-menu")).not.toHaveAttribute("open", "");
  const column = page.getByRole("button", {
    name: "Section actions for Blush",
  });
  await column.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("spinbutton", { name: "Photos per row for Blush" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("spinbutton", { name: "Photos per row for Blush" }),
  ).not.toBeVisible();
  await expect(column).toBeFocused();
  report.checks.push(
    "Tools and column popovers open from the keyboard; Tab reaches actions; Escape closes and restores focus",
  );
  assert.deepEqual(report.errors, []);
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
