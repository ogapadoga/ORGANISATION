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

const session = await verificationSession("portrait-dialogs");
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
  const before = process.env.PORTRAIT_CAPTURE_BEFORE === "1";
  const shot = async (name) => {
    await pause(300);
    await page.screenshot({ path: join(session.output, name + ".png") });
  };
  for (const [width, height] of [
    [1520, 940],
    [1180, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("heading", { name: "Portrait catalogue." }).waitFor();
    for (const theme of ["light", "dark"]) {
      if (theme === "dark")
        await page.getByRole("switch", { name: "Dark mode" }).click();
      const prefix = `${theme}-${width}`;
      await page.locator(".portrait").first().focus();
      await page.keyboard.press("Enter");
      const profile = page.getByRole("dialog", { name: "Portrait profile" });
      await profile.waitFor();
      await shot(prefix + "-profile");
      if (!before) {
        await expect(
          profile.getByRole("group", { name: "Rating decision" }),
        ).toBeVisible();
        await expect(
          profile.getByRole("button", { name: "Close profile" }),
        ).toHaveCount(0);
        await profile
          .getByRole("button", { name: "Pick", exact: true })
          .click();
        await expect(
          profile.getByRole("button", { name: "Pick", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
      }
      await profile
        .getByRole("button", { name: "Review photo", exact: true })
        .click();
      const review = page.getByRole("dialog", { name: "Portrait review" });
      await review.waitFor();
      if (!before) {
        await expect(
          review.getByRole("button", { name: "Pick", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await review
          .getByRole("combobox", { name: "Portrait rating" })
          .selectOption("4");
        await expect(
          review.getByRole("button", { name: "Reject", exact: true }),
        ).toBeEnabled();
        await review
          .getByRole("button", { name: "Reject", exact: true })
          .click();
        await expect(
          review.getByRole("button", { name: "Reject", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
      }
      await pause(700);
      await shot(prefix + "-review");
      if (!before) {
        const img = review.locator(".review-stage img");
        if (await img.count()) {
          const dimensions = await img.evaluate((el) => ({
            width: el.width,
            height: el.height,
            naturalWidth: el.naturalWidth,
            naturalHeight: el.naturalHeight,
          }));
          assert.ok(
            dimensions.width > 0 && dimensions.height > 0,
            JSON.stringify(dimensions),
          );
          assert.ok(
            dimensions.width <= dimensions.naturalWidth * 2 + 1 &&
              dimensions.height <= dimensions.naturalHeight * 2 + 1,
            JSON.stringify(dimensions),
          );
          report.views.push({ prefix, dimensions });
          if (prefix === "light-1520") {
            await img.dblclick();
            await expect(review).toHaveClass(/review-cinema/);
            await pause(300);
            const cinema = await img.evaluate((el) => ({
              width: el.width,
              height: el.height,
              naturalWidth: el.naturalWidth,
              naturalHeight: el.naturalHeight,
              background: getComputedStyle(el.parentElement).backgroundColor,
            }));
            assert.ok(
              cinema.width <= cinema.naturalWidth * 2 + 1 &&
                cinema.height <= cinema.naturalHeight * 2 + 1,
              JSON.stringify(cinema),
            );
            assert.equal(cinema.background, "rgb(0, 0, 0)");
            await shot(prefix + "-fullscreen");
            await page.keyboard.press("Escape");
            await expect(review).not.toHaveClass(/review-cinema/);
          }
        }
        await expect(
          review.getByRole("button", { name: "Review keyboard shortcuts" }),
        ).toHaveAttribute("title", /P pick/);
      }
      await page.keyboard.press("Escape");
      if (await profile.isVisible().catch(() => false))
        await page.keyboard.press("Escape");
      if (!before) {
        await page.locator(".portrait").first().focus();
        await page.keyboard.press("Enter");
        await expect(
          profile.getByRole("button", { name: "Reject", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(
          profile.getByRole("combobox", { name: "Portrait rating" }),
        ).toHaveValue("4");
        await page.keyboard.press("Escape");
      }
      await page
        .getByRole("button", { name: "Add portrait", exact: true })
        .click();
      const editor = page.getByRole("dialog", { name: "Add portrait" });
      await expect(
        editor.getByRole("textbox", { name: "Name", exact: true }),
      ).toBeFocused();
      await shot(prefix + "-add-portrait");
      if (!before) {
        await expect(
          editor.getByRole("button", { name: "Add photo…", exact: true }),
        ).toBeVisible();
        const sizing = await editor.evaluate((el) => ({
          scroll: el.scrollHeight,
          client: el.clientHeight,
        }));
        assert.ok(sizing.scroll <= sizing.client + 1, JSON.stringify(sizing));
      }
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", {
        name: "Quick search and commands",
      });
      await palette.waitFor();
      await shot(prefix + "-palette");
      if (!before) {
        const sizing = await palette.evaluate((el) => ({
          scroll: el.scrollHeight,
          client: el.clientHeight,
        }));
        assert.ok(sizing.scroll <= sizing.client + 1, JSON.stringify(sizing));
        const input = palette.getByRole("combobox");
        await expect(input).toBeFocused();
        const first = await input.getAttribute("aria-activedescendant");
        await input.press("ArrowDown");
        assert.notEqual(
          await input.getAttribute("aria-activedescendant"),
          first,
        );
        await expect(input).toBeFocused();
        await input.fill("reset");
        await expect(palette.getByRole("option").first()).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await input.fill("Amelia");
        await expect(
          palette.getByRole("group", { name: "Portraits" }),
        ).toBeVisible();
        await expect(
          palette.getByRole("option").first().locator("img"),
        ).toBeVisible();
        await shot(prefix + "-palette-portraits");
      }
      await page.keyboard.press("Escape");
    }
    await page.getByRole("switch", { name: "Dark mode" }).click();
  }
  report.checks.push(
    process.env.PORTRAIT_CAPTURE_BEFORE === "1"
      ? "Before captures"
      : "Profile-to-Review decision and Review-to-Profile rating/decision persistence; review image size; Name focus and form fit; palette grouping, thumbnails and keyboard focus",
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
