import { copyFile, writeFile, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { project, base, directory, atomic, exists } from "./support.mjs";
import { Workload, integrity } from "./workload.mjs";

const root = await directory(join(base, `close-during-paste-${Date.now()}`));
const dataRoot = await directory(join(root, "catalogue")),
  binary = join(root, "bin", "organisation-stress.exe");
await directory(join(root, "bin"));
const lock = await open(join(base, "controller.lock"), "wx");
await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
await lock.close();
const events = [],
  state = {};
let driver;
try {
  await copyFile(
    join(
      project,
      "quality-reports",
      "stress-48h",
      "stress-bin",
      "organisation-stress.exe",
    ),
    binary,
  );
  await atomic(join(dataRoot, ".stress-isolation.json"), {
    purpose: "organisation-stress-test",
    applicationIdentity: "com.local.organisation.stresstest",
    runId: randomUUID(),
  });
  driver = new Workload({
    root,
    dataRoot,
    binary,
    port: 28881,
    session: "probe",
    count: () => {},
    update: (values) => Object.assign(state, values),
    event: (type, data) => events.push({ type, ...data }),
  });
  await driver.start(true);
  await driver.page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 7680;
    c.height = 4320;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffaabb";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#124578";
    ctx.fillRect(300, 300, 5000, 2500);
    window.__stressSamples[11] = Array.from(
      Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (v) =>
        v.charCodeAt(0),
      ),
    );
    c.width = c.height = 0;
    window.__stressImage = 11;
  });
  const id = await driver.page
    .locator(".catalogue .portrait")
    .first()
    .getAttribute("data-portrait-id");
  const before = (await driver.row(id)).thumbnailPath;
  await driver.card(id).focus();
  await driver.key("Enter");
  const profile = driver.page.getByRole("dialog", {
    name: "Portrait profile",
    exact: true,
  });
  await expect(profile).toBeVisible();
  await driver.key("Control+v");
  await expect(
    profile.getByRole("region", { name: "Profile photo", exact: true }),
  ).toHaveAttribute("aria-busy", "true");
  await driver.stop();
  integrity(dataRoot);
  const db = new DatabaseSync(join(dataRoot, "catalogue.sqlite3"), {
    readOnly: true,
  });
  let after;
  try {
    after = db
      .prepare("SELECT thumbnail_path FROM portraits WHERE id=?")
      .get(id).thumbnail_path;
  } finally {
    db.close();
  }
  await atomic(join(root, "result.json"), {
    before,
    after,
    events,
    integrity: "ok",
    acceptedPasteSurvived: !!after && after !== before,
  });
  console.log(
    JSON.stringify({
      root,
      acceptedPasteSurvived: !!after && after !== before,
      integrity: "ok",
    }),
  );
  assert.ok(
    after && after !== before,
    "Closing the app during an accepted paste lost the pending photo save",
  );
} finally {
  if (driver?.child?.exitCode === null && driver.child.signalCode === null)
    await driver.stop(true);
  await writeFile(join(root, "events.json"), JSON.stringify(events, null, 2));
  if (await exists(join(base, "controller.lock")))
    await unlink(join(base, "controller.lock"));
}
