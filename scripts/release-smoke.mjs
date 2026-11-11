import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const child = spawn(
  resolve(
    process.env.ORGANISATION_RELEASE_EXE ??
      "src-tauri/target/release/organisation.exe",
  ),
  [],
  {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-port=9338 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost, EXCLUDE localhost"',
    },
    stdio: "ignore",
  },
);
let browser;
const report = { status: "PENDING" };
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch("http://127.0.0.1:9338/json/version")).ok) break;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:9338");
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor({ timeout: 15000 });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole("heading", { name: "ORGANISATION", exact: true })
    .waitFor();
  assert.equal(await page.getByRole("region").count(), 3);
  const data = await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("load_catalogue"),
  );
  assert.equal(data.sections.length, 3);
  const canvas = await page.evaluate(() => {
    const plane = document.querySelector(".catalogue-plane");
    const panels = Array.from(
      document.querySelectorAll(".catalogue-plane .section"),
    );
    return {
      scale: document
        .querySelector(".catalogue")
        ?.getAttribute("data-zoom-scale"),
      gridColumns: plane ? getComputedStyle(plane).gridTemplateColumns : "",
      panelPositions: panels.map((panel) => panel.getBoundingClientRect().x),
    };
  });
  assert.equal(canvas.panelPositions.length, 3);
  assert.ok(canvas.panelPositions[0] < canvas.panelPositions[1]);
  assert.ok(canvas.panelPositions[1] < canvas.panelPositions[2]);
  report.canvas = canvas;
  await page.evaluate(() => document.fonts.ready);
  const session = await context.newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: ".portrait-name .editable-name",
  });
  assert.ok(nodeId, "portrait name is visible in the catalogue");
  const { fonts } = await session.send("CSS.getPlatformFontsForNode", {
    nodeId,
  });
  assert.ok(
    fonts.some(
      (font) =>
        font.postScriptName === "WoodfordBournePRO-BoldItalic" &&
        font.isCustomFont &&
        font.glyphCount > 0,
    ),
    "portrait name uses the bundled Woodford Bourne PRO Bold Italic font",
  );
  report.nameFont = fonts;
  await session.detach();
  report.status = "PASS";
  report.portraits = data.portraits.length;
  report.offline = true;
  console.log("PASS final optimized executable launch and offline reload");
} catch (e) {
  report.status = "FAIL";
  report.error = String(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child.exitCode === null && !child.killed) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
  }
  await writeFile(
    "evidence/release-smoke.json",
    JSON.stringify(report, null, 2),
  );
}
