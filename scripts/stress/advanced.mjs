import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  unlink,
  stat,
} from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { directory, hash, scoped, exists } from "./support.mjs";

export async function assault(d) {
  const seed = d.rng?.state ?? 1;
  const actions = await d.page.evaluate(async (seed) => {
    const buttons = [
      ...document.querySelectorAll(
        '.toolbar nav[aria-label="Section focus"] button',
      ),
    ];
    if (buttons.length !== 4) throw new Error("Missing section focus controls");
    let state = seed >>> 0 || 1;
    const actions = [];
    for (let i = 0; i < 40; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      const button = buttons[state % buttons.length];
      const at = performance.now();
      button.click();
      actions.push({ at, name: button.textContent.trim() });
      await new Promise((r) => setTimeout(r, 50));
    }
    buttons[0].click();
    return actions;
  }, seed);
  d.event("button-assault", {
    seed,
    rate: "20 activation attempts/second",
    actions,
  });
  d.count("uiActions", null, actions.length + 1);
  d.count("assaultBursts");
}

export async function images(d, round) {
  const corpus = await directory(join(d.dataRoot, "synthetic-images"));
  const specs = [
    ["tiny.png", 1, 1, "image/png"],
    ["Transparent Ω.png", 512, 512, "image/png"],
    ["Landscape.jpg", 1600, 700, "image/jpeg"],
    ["Portrait.webp", 480, 1200, "image/webp"],
    ["Four K.png", 3840, 2160, "image/png"],
    ["Eight K.png", 7680, 4320, "image/png"],
  ];
  for (let i = 0; i < specs.length; i++) {
    const [name, width, height, format] = specs[i],
      path = scoped(d.dataRoot, join(corpus, name));
    if (!(await exists(path))) {
      const bytes = await d.page.evaluate(
        ({ width, height, format, transparent }) => {
          const c = document.createElement("canvas");
          c.width = width;
          c.height = height;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#73a4b8";
          if (!transparent) ctx.fillRect(0, 0, width, height);
          ctx.fillStyle = "#f6b7c9";
          ctx.fillRect(width * 0.15, height * 0.2, width * 0.6, height * 0.6);
          const encoded = c.toDataURL(format, 0.82);
          c.width = c.height = 0;
          return Array.from(
            Uint8Array.from(atob(encoded.split(",")[1]), (v) =>
              v.charCodeAt(0),
            ),
          );
        },
        { width, height, format, transparent: i === 1 },
      );
      await writeFile(path, Buffer.from(bytes));
    }
    const original = hash(await readFile(path));
    const imported = await d.call("crop_import", { kind: "file", path }, 90000);
    assert.equal(imported.width, width);
    assert.equal(imported.height, height);
    assert.ok((await stat(imported.source)).size > 0);
    await d.call("crop_release", { token: imported.token });
    assert.equal(hash(await readFile(path)), original);
    d.count("imageImports");
  }
  const first = join(corpus, "Landscape.jpg"),
    longName = join(
      corpus,
      "Unicode 衣服 Ω " + "long-name-".repeat(16) + ".jpg",
    );
  if (!(await exists(longName)))
    await writeFile(longName, await readFile(first));
  const moved = join(corpus, "Renamed Ω.jpg");
  await rename(longName, moved);
  const imported = await d.call("crop_import", { kind: "file", path: moved });
  await d.call("crop_release", { token: imported.token });
  await unlink(moved);
  d.count("fixtureFileOperations", null, 3);
  const fingerprint = await d.fingerprint();
  for (const [name, bytes] of [
    ["Truncated.png", [137, 80, 78, 71, 13, 10, 26, 10, 0]],
    ["Unsupported.txt", [72, 101, 108, 108, 111]],
    ["Empty.jpg", []],
  ]) {
    const path = join(corpus, name);
    await writeFile(path, Buffer.from(bytes));
    await assert.rejects(d.call("crop_import", { kind: "file", path }));
    d.count("rejectedInvalidImages");
  }
  await assert.rejects(
    d.call("crop_import", { kind: "file", path: join(corpus, "missing.png") }),
  );
  assert.equal(await d.fingerprint(), fingerprint);
  d.event("image-corpus-checked", {
    round,
    cases: specs.map((s) => s[0]),
    covered:
      "1px, alpha, JPG, WebP, 4K, 8K, Unicode, long names, rename/delete, corrupt/empty/missing input",
  });
}

export async function tools(d, round) {
  await d.click(
    d.page.getByRole("button", { name: "Studio tools", exact: true }),
  );
  for (const name of [
    "Projects",
    "Smart Rooms",
    "Import inbox",
    "Spreadsheet",
    "Colour search",
    "Storage health",
  ]) {
    await d.click(d.page.getByRole("tab", { name, exact: true }));
    await expect(d.page.locator(".power-panel")).toBeVisible();
  }
  await d.click(
    d.page
      .locator(".power-page")
      .getByRole("button", { name: "← Portraits", exact: true }),
  );
  const people = (await d.snapshot()).portraits.slice(0, 4),
    state = await d.call("power_load");
  let project = state.projects.find((p) => p.name === "Stress workspace");
  if (!project) {
    await d.call("power_edit", {
      action: {
        kind: "project",
        id: null,
        name: "Stress workspace",
        notes: "Synthetic only",
      },
    });
    project = (await d.call("power_load")).projects.find(
      (p) => p.name === "Stress workspace",
    );
    assert.ok(project, "Created project must be loadable by stable ID");
  }
  await d.call("power_edit", {
    action: {
      kind: "members",
      projectId: project.id,
      ids: people.map((p) => p.id),
    },
  });
  await d.call("power_edit", {
    action: {
      kind: "review",
      portraitId: people[0].id,
      projectId: project.id,
      rating: round % 6,
      decision: "pick",
      notes: `Private project round ${round}`,
    },
  });
  const room = state.smart_rooms.find((r) => r.name === "Stress smart room");
  await d.call("power_edit", {
    action: {
      kind: "room",
      id: room?.id ?? null,
      name: "Stress smart room",
      colour: "#dbe8ef",
      rule: {
        query: "",
        minRating: 0,
        decision: "any",
        tagIds: [],
        tagMode: "all",
        folder: "any",
        projectId: project.id,
      },
    },
  });
  await d.call("power_colours", { ids: people.map((p) => p.id) });
  const health = await d.call("power_storage", { cleanup: null });
  assert.equal(health.missing, 0);
  const file = join(d.dataRoot, `export-${round}.csv`);
  await d.call("power_sheet_io", {
    path: file,
    text: "id,name\r\n" + people[0].id + ',"Stress Ω"\r\n',
  });
  await assert.rejects(
    d.call("power_sheet_io", { path: file, text: "overwrite" }),
  );
  await unlink(file);
  d.count("studioOperations", null, 8);
  await d.reload();
}

export async function backup(d) {
  const before = await d.fingerprint();
  const made = await d.call("create_backup", {}, 90000);
  assert.equal(made.integrity, "verified");
  const checked = await d.call("inspect_backup", { path: made.path }, 90000);
  assert.equal(checked.portraitCount, 1000);
  assert.equal(await d.fingerprint(), before);
  const list = await d.call("list_backups");
  for (const older of list.slice(5)) {
    scoped(d.dataRoot, older.path);
    await d.call("delete_backup", { id: older.id });
  }
  d.count("verifiedBackups");
}

export async function windowResize(d) {
  const before = await d.fingerprint();
  for (const [width, height] of [
    [1180, 720],
    [1920, 1080],
    [1440, 960],
  ]) {
    await d.call("plugin:window|set_size", {
      label: "main",
      value: { Logical: { width, height } },
    });
    await expect.poll(() => d.page.evaluate(() => innerWidth)).toBe(width);
    d.count("windowResizes");
  }
  assert.equal(await d.fingerprint(), before);
}
