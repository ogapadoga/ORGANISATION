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

const session = await verificationSession("css-consolidation");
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
  for (const theme of ["light", "dark"]) {
    if (theme === "dark")
      await page.getByRole("switch", { name: "Dark mode" }).click();
    const result = await page.evaluate(() => {
      const host = document.createElement("div");
      host.innerHTML = `<div class="keep-notes-page"><div class="note-color-rose"></div><div class="note-color-blue"></div></div><dialog open><form><label class="tag-check"><input type="checkbox">Pinned</label><label class="checkbox"><input type="checkbox">Confirm</label></form></dialog><div class="director-desk"><div class="desk-object"><button class="desk-folder">Folder</button></div><button class="desk-edge-label">Label</button></div>`;
      host.style.cssText = "position:fixed;left:-10000px;top:0";
      document.querySelector(".appearance-root").append(host);
      const css = (selector) => getComputedStyle(host.querySelector(selector));
      const values = {
        rose: css(".note-color-rose").backgroundColor,
        blue: css(".note-color-blue").backgroundColor,
        tagCheck: css(".tag-check").flexDirection,
        checkbox: css(".checkbox").flexDirection,
        folderPadding: css(".desk-folder").padding,
        label: css(".desk-edge-label").backgroundColor,
      };
      host.remove();
      return values;
    });
    assert.equal(result.rose, "rgb(242, 220, 228)");
    assert.equal(result.blue, "rgb(220, 232, 243)");
    assert.equal(result.tagCheck, "row");
    assert.equal(result.checkbox, "row");
    assert.equal(result.folderPadding, "3px 6px");
    assert.equal(
      result.label,
      theme === "dark" ? "rgb(44, 44, 44)" : "rgb(255, 255, 255)",
    );
    report.checks.push(
      `${theme}: saved note palettes, checkbox rows, Director labels and folder controls preserved without important`,
    );
  }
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
