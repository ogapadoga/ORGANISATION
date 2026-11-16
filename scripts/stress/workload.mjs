import { chromium, expect } from "@playwright/test";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createWriteStream } from "node:fs";
import { readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import {
  directory,
  sleep,
  stableState,
  hash,
  exists,
  project,
  requireCapturedBuild,
} from "./support.mjs";
import { assault, images, tools, backup, windowResize } from "./advanced.mjs";

const themes = [
  ["lunar", "Lunar Ritual"],
  ["crimson", "Crimson Cathedral"],
  ["gothic", "Gothic Manor"],
  ["celestial", "Celestial Archive"],
  ["editorial", "Luxury Editorial"],
  ["romantic", "Soft Romantic"],
  ["corporate", "Corporate Intelligence"],
  ["vault", "Data Vault"],
  ["earth", "Earth Archive"],
  ["minimal", "Minimal Monochrome"],
];
export class Workload {
  constructor(options) {
    Object.assign(this, options);
    this.fault = null;
    this.consoleErrors = [];
    this.expectedExit = false;
    this.verified = false;
  }
  async phase(name, work) {
    this.update({ phase: name });
    this.event("phase", { name });
    const started = performance.now();
    let watchdog;
    try {
      await Promise.race([
        work(),
        new Promise((_, reject) => {
          watchdog = setTimeout(
            () => reject(new Error(`Phase watchdog: ${name}`)),
            120000,
          );
        }),
      ]);
    } finally {
      clearTimeout(watchdog);
    }
    if (this.fault) throw this.fault;
    this.count("phases", name);
    this.addActive?.(performance.now() - started);
    this.event("phase-ok", {
      name,
      ms: Math.round(performance.now() - started),
    });
  }
  async call(command, args = {}, timeout = 30000) {
    const logged = structuredClone(args);
    for (const key of ["bytes", "png"])
      if (Array.isArray(logged[key]))
        logged[key] = {
          length: logged[key].length,
          sha256: hash(Buffer.from(logged[key])),
        };
    if (logged.crop?.png)
      logged.crop.png = {
        length: logged.crop.png.length,
        sha256: hash(Buffer.from(logged.crop.png)),
      };
    this.event("native-action", { command, args: logged });
    let timer;
    try {
      return await Promise.race([
        this.page.evaluate(
          ({ command, args }) =>
            window.__TAURI_INTERNALS__.invoke(command, args),
          { command, args },
        ),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`IPC timeout: ${command}`)),
            timeout,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  async click(locator, options) {
    this.event("ui-click", { selector: locator.toString(), options });
    await locator.click(options);
    this.count("uiActions");
  }
  async key(key) {
    this.event("ui-key", { key });
    await this.page.keyboard.press(key);
    this.count("uiActions");
  }
  async fill(locator, text) {
    this.event("ui-fill", { selector: locator.toString(), text });
    await locator.fill(text);
    this.count("uiActions");
  }
  async snapshot() {
    return this.call("load_catalogue");
  }
  card(id) {
    return this.page
      .locator(`[data-portrait-id="${id}"]`)
      .filter({ visible: true })
      .first();
  }
  async row(id) {
    return (await this.snapshot()).portraits.find((p) => p.id === id);
  }
  async fingerprint() {
    return stableState(
      await this.snapshot(),
      await this.call("director_load"),
      await this.call("load_project_notes"),
    );
  }
  async start(seed) {
    await requireCapturedBuild(this.binary);
    await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        join(project, "scripts", "stress", "build-identity.ps1"),
        "-BinaryPath",
        this.binary,
      ],
      { windowsHide: true, timeout: 10000 },
    );
    this.expectedExit = false;
    const env = { ...process.env };
    delete env.ORGANISATION_SEED;
    this.nativeLog = createWriteStream(
      join(this.root, `native-${this.session}.log`),
      { flags: "a" },
    );
    this.child = spawn(this.binary, [], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...env,
        ORGANISATION_DATA_DIR: this.dataRoot,
        ...(seed ? { ORGANISATION_SEED: "1000" } : {}),
        WEBVIEW2_USER_DATA_FOLDER: join(this.dataRoot, "webview"),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${this.port} --remote-debugging-address=127.0.0.1 --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion`,
      },
    });
    let logBytes = 0;
    for (const stream of [this.child.stdout, this.child.stderr])
      stream.on("data", (data) => {
        if (logBytes < 2 * 1024 * 1024) {
          this.nativeLog.write(data);
          logBytes += data.length;
        }
      });
    this.child.on("error", (error) => {
      this.fault = error;
    });
    this.child.on("exit", (code, signal) => {
      if (!this.expectedExit)
        this.fault = new Error(
          `Unexpected native process exit: code=${code}, signal=${signal}`,
        );
      this.event("app-exit", {
        pid: this.child.pid,
        code,
        signal,
        expected: this.expectedExit,
      });
    });
    this.update({ appPid: this.child.pid, appParentPid: process.pid });
    let ready = false;
    for (let i = 0; i < 200; i++) {
      if (this.fault) throw this.fault;
      try {
        ready = (
          await fetch(`http://127.0.0.1:${this.port}/json/version`, {
            signal: AbortSignal.timeout(1000),
          })
        ).ok;
      } catch (error) {
        if (
          !(error instanceof TypeError) &&
          !["TimeoutError", "AbortError"].includes(error.name)
        )
          throw error;
      }
      if (ready) break;
      await sleep(100);
    }
    assert.ok(ready, "Isolated WebView did not start");
    this.browser = await chromium.connectOverCDP(
      `http://127.0.0.1:${this.port}`,
      { timeout: 15000 },
    );
    const context = this.browser.contexts()[0];
    this.page = context.pages()[0];
    this.page.setDefaultTimeout(10000);
    this.page.on("pageerror", (error) => {
      this.fault = new Error(`Uncaught webview error: ${error.stack ?? error}`);
    });
    this.page.on("crash", () => {
      this.fault = new Error("WebView renderer crashed");
    });
    this.page.on("console", (message) => {
      if (message.type() === "error" && this.consoleErrors.length < 200)
        this.consoleErrors.push(message.text());
    });
    await context.setOffline(true);
    await this.page
      .locator(".catalogue")
      .waitFor({ state: "visible", timeout: 20000 });
    assert.equal(
      await this.call("plugin:window|title", { label: "main" }),
      "ORGANISATION — ISOLATED STRESS TEST",
      "Refusing an unrelated CDP endpoint",
    );
    await this.page
      .locator(".catalogue")
      .waitFor({ state: "visible", timeout: 20000 });
    // Before any mutation, prove this WebView is connected to OUR new SQLite file.
    const db = new DatabaseSync(join(this.dataRoot, "catalogue.sqlite3"), {
      readOnly: true,
    });
    try {
      const expected = db
        .prepare("SELECT id FROM portraits ORDER BY id")
        .all()
        .map((p) => p.id);
      const data = await this.snapshot();
      assert.equal(data.edition, "desktop");
      assert.deepEqual(data.portraits.map((p) => p.id).sort(), expected);
      assert.ok(
        expected.length >= 900,
        "Only the seeded isolated catalogue is allowed",
      );
    } finally {
      db.close();
    }
    this.count("launches");
    this.verified = true;
    await this.prepareClipboard();
  }
  async prepareClipboard() {
    await this.page.evaluate(() => {
      window.__stressPerf = { frames: [], longTasks: [] };
      let last;
      const frame = (now) => {
        if (last !== undefined) {
          window.__stressPerf.frames.push(now - last);
          if (window.__stressPerf.frames.length > 300)
            window.__stressPerf.frames.shift();
        }
        last = now;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      if (
        window.PerformanceObserver?.supportedEntryTypes.includes("longtask")
      ) {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            window.__stressPerf.longTasks.push(entry.duration);
          window.__stressPerf.longTasks =
            window.__stressPerf.longTasks.slice(-300);
        });
        observer.observe({ entryTypes: ["longtask"] });
      }
      const samples = [];
      for (let i = 0; i < 12; i++) {
        const canvas = document.createElement("canvas");
        canvas.width = i === 11 ? 2048 : 360 + i * 16;
        canvas.height = i === 11 ? 1152 : 480 + i * 16;
        const ctx = canvas.getContext("2d"),
          gradient = ctx.createLinearGradient(
            0,
            0,
            canvas.width,
            canvas.height,
          );
        gradient.addColorStop(0, `hsl(${i * 29} 65% 70%)`);
        gradient.addColorStop(1, `hsl(${i * 29 + 80} 45% 25%)`);
        // Keep the repeating corpus small on disk without reducing decoded pixel
        // dimensions. Large/corrupt/format cases run separately; retaining every
        // high-entropy cover through albums/history would exhaust the fixture budget.
        ctx.fillStyle = `hsl(${i * 29} 65% 70%)`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = gradient;
        ctx.fillRect(
          0,
          0,
          Math.min(80, canvas.width),
          Math.min(80, canvas.height),
        );
        ctx.fillStyle = "#fff";
        ctx.fillRect(
          canvas.width * 0.2,
          canvas.height * 0.25,
          canvas.width * 0.6,
          canvas.height * 0.5,
        );
        ctx.fillStyle = "#111";
        ctx.font = `${canvas.width / 9}px sans-serif`;
        ctx.fillText(`TEST ${i}`, canvas.width * 0.25, canvas.height * 0.52);
        samples.push(
          Array.from(
            Uint8Array.from(
              atob(canvas.toDataURL("image/png").split(",")[1]),
              (c) => c.charCodeAt(0),
            ),
          ),
        );
      }
      window.__stressSamples = samples;
      window.__stressImage = 0;
      window.__stressFeeds = 0;
      const originalFetch = window.fetch.bind(window);
      window.fetch = (url, init, ...rest) => {
        const route = decodeURIComponent(
          new URL(typeof url === "string" ? url : url.url, location.href)
            .pathname,
        );
        if (route === "/crop_import" && typeof init?.body === "string") {
          const args = JSON.parse(init.body);
          if (args.kind === "clipboard") {
            window.__stressFeeds++;
            return originalFetch(
              url,
              {
                ...init,
                body: JSON.stringify({
                  ...args,
                  kind: "bytes",
                  bytes: samples[window.__stressImage % samples.length],
                }),
              },
              ...rest,
            );
          }
        }
        return originalFetch(url, init, ...rest);
      };
    });
  }
  async reload() {
    await this.page.reload();
    await this.page.locator(".catalogue").waitFor({ state: "visible" });
    await this.prepareClipboard();
  }
  async warmup() {
    const all = (await this.snapshot()).portraits;
    const folder = await directory(join(this.dataRoot, "Linked sentinel Ω"));
    const sentinel = join(folder, "DO-NOT-CHANGE.txt");
    await writeFile(sentinel, "ORGANISATION isolated stress sentinel\n");
    this.sentinel = sentinel;
    for (let i = 0; i < 24; i++) {
      const person = all[i];
      const bytes = await this.page.evaluate(
        (index) => window.__stressSamples[index % 11],
        i,
      );
      await this.call("save_portrait_image_bytes", {
        input: {
          id: person.id,
          sectionId: person.sectionId,
          displayName: person.displayName,
          notes: person.notes,
          linkedFolderPath: i < 3 ? folder : null,
        },
        bytes,
      });
      this.count("seedPhotos");
    }
    for (let i = 0; i < themes.length; i++) {
      const [themeId, name] = themes[i];
      const id = await this.call("save_tag", {
        input: {
          id: null,
          name,
          description: "Stress fixture",
          themeId,
          overrides: {},
          pinned: false,
        },
      });
      await this.call("assign_tags", {
        portraitIds: all.slice(i * 9, i * 9 + 9).map((p) => p.id),
        tagIds: [id],
        mode: "add",
      });
    }
    await this.reload();
  }
  async pasteBurst(round) {
    const visible = await this.page
      .locator(".catalogue .portrait[data-portrait-id]")
      .filter({ visible: true })
      .evaluateAll((els) =>
        els.slice(0, 12).map((el) => el.dataset.portraitId),
      );
    assert.ok(visible.length >= 6);
    for (let i = 0; i < 12; i++) {
      const id = visible[(round + i) % visible.length],
        before = (await this.row(id)).thumbnailPath;
      await this.card(id).focus();
      await this.key("Enter");
      const profile = this.page.getByRole("dialog", {
        name: "Portrait profile",
        exact: true,
      });
      await expect(profile).toBeVisible();
      await this.page.evaluate(
        (index) => {
          window.__stressImage = index;
        },
        (round + i) % 12,
      );
      // A real Ctrl+V input followed by a deliberately rapid duplicate-key burst.
      await this.key("Control+v");
      await profile.evaluate((dialog) => {
        for (let n = 0; n < 12; n++)
          dialog.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "v",
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            }),
          );
      });
      this.count("uiActions", null, 12);
      if (i % 4 === 3)
        await this.click(
          profile.getByRole("button", { name: "Close profile", exact: true }),
        );
      await expect
        .poll(async () => (await this.row(id)).thumbnailPath, {
          timeout: 30000,
        })
        .not.toBe(before);
      if (i % 4 !== 3) {
        await expect(
          profile.getByText("Photo saved.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await this.click(
          profile.getByRole("button", { name: "Close profile", exact: true }),
        );
      }
      const saved = await this.row(id);
      assert.ok((await stat(saved.thumbnailPath)).size > 0);
      this.count("pastes");
    }
    assert.ok(
      await this.page.evaluate(() => window.__stressFeeds > 0),
      "Private paste feed was not used; never use the system clipboard in this runner",
    );
  }
  async namesAndModes(round) {
    await this.click(
      this.page.getByRole("button", { name: "Name Editing Mode", exact: true }),
    );
    const target = this.page
      .locator(".catalogue .portrait-name")
      .filter({ visible: true })
      .first();
    await target.hover();
    this.count("uiActions");
    const input = this.page.locator(
      '.catalogue input[aria-label^="Edit name for"]',
    );
    await expect(input).toBeVisible();
    await this.fill(input, `Stress ${round} Ω`);
    await this.key("Enter");
    await expect(input).toHaveCount(0);
    await this.click(
      this.page.getByRole("button", { name: "Name Editing Mode", exact: true }),
    );
    for (const mode of ["Folder Linking Mode", "Photo Installation Mode"]) {
      const button = this.page.getByRole("button", { name: mode, exact: true });
      await this.click(button);
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await this.click(button);
      await expect(button).toHaveAttribute("aria-pressed", "false");
    }
  }
  async deletion() {
    const controls = this.page.locator(".gallery-workspace-controls"),
      undo = controls.getByRole("button", { name: "Undo", exact: true }),
      redo = controls.getByRole("button", { name: "Redo", exact: true });
    const card = this.page
      .locator(".catalogue .portrait[data-portrait-id]")
      .filter({ visible: true })
      .first();
    const id = await card.getAttribute("data-portrait-id"),
      before = (await this.snapshot()).portraits.length;
    const photo = card.locator(".portrait-photo");
    const hit = await photo.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        width: r.width,
        height: r.height,
        id: document
          .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          ?.closest("[data-portrait-id]")
          ?.getAttribute("data-portrait-id"),
      };
    });
    this.event("right-click-hit-target", { expected: id, ...hit });
    assert.equal(
      hit.id,
      id,
      "Another portrait intercepts the rendered photo centre",
    );
    await this.click(photo, { button: "right" });
    await this.click(
      this.page.getByRole("menuitem", { name: "Delete card", exact: true }),
    );
    const gate = this.page.getByRole("dialog", {
      name: "Type Delete to continue",
      exact: true,
    });
    await this.fill(gate.getByLabel("Type Delete", { exact: true }), "delete");
    await expect(
      gate.getByRole("button", { name: "Continue to confirmation" }),
    ).toBeDisabled();
    assert.equal((await this.snapshot()).portraits.length, before);
    await this.fill(gate.getByLabel("Type Delete", { exact: true }), "Delete");
    await this.click(
      gate.getByRole("button", { name: "Continue to confirmation" }),
    );
    await this.click(
      this.page
        .getByRole("dialog", { name: "Delete portrait card?", exact: true })
        .getByRole("button", { name: "Delete card", exact: true }),
    );
    await expect.poll(async () => !!(await this.row(id))).toBe(false);
    await expect(
      this.page.getByRole("dialog", {
        name: "Delete portrait card?",
        exact: true,
      }),
    ).toBeHidden();
    this.count("deletes");
    // A native row can change before the UI finishes its history refresh. The
    // next dependent shortcut must wait for the same readiness a user can see.
    await expect(undo).toBeEnabled();
    await this.key("Control+z");
    await expect.poll(async () => !!(await this.row(id))).toBe(true);
    await expect(redo).toBeEnabled();
    this.count("undo");
    await this.key("Control+y");
    await expect.poll(async () => !!(await this.row(id))).toBe(false);
    await expect(undo).toBeEnabled();
    this.count("redo");
    await this.key("Control+z");
    await expect.poll(async () => !!(await this.row(id))).toBe(true);
    await expect(redo).toBeEnabled();
    this.count("undo");
    assert.equal((await this.snapshot()).portraits.length, before);
  }
  async canvasAndSearch(round) {
    const before = (await this.snapshot()).portraits.map((p) => [
      p.id,
      p.sectionId,
      p.sortOrder,
    ]);
    for (const name of ["Blush", "Powder", "Cream", "ALL"]) {
      await this.click(
        this.page
          .getByRole("button", { name, exact: true })
          .filter({ visible: true })
          .first(),
      );
    }
    const box = await this.page.locator(".catalogue").boundingBox();
    await this.page.mouse.move(
      box.x + box.width * 0.5,
      box.y + box.height * 0.5,
    );
    await this.page.keyboard.down("Control");
    for (let i = 0; i < 24; i++) {
      await this.page.mouse.wheel(0, i < 12 ? -90 : 90);
      this.count("uiActions");
    }
    await this.page.keyboard.up("Control");
    await this.page.keyboard.down("Space");
    for (let i = 0; i < 8; i++) {
      await this.page.mouse.move(
        box.x + box.width * 0.5,
        box.y + box.height * 0.45,
      );
      await this.page.mouse.down();
      await this.page.mouse.move(
        box.x + box.width * (i % 2 ? 0.3 : 0.7),
        box.y + box.height * (i % 2 ? 0.3 : 0.7),
        { steps: 4 },
      );
      await this.page.mouse.up();
      this.count("uiActions", null, 6);
    }
    await this.page.keyboard.up("Space");
    await this.click(
      this.page.getByRole("button", { name: "Reset view", exact: true }),
    );
    const search = this.page.getByRole("textbox", {
      name: "Search portraits",
    });
    for (const query of ["Portrait", "zz-no-match", "Stress", ""])
      await this.fill(search, query);
    assert.deepEqual(
      (await this.snapshot()).portraits.map((p) => [
        p.id,
        p.sectionId,
        p.sortOrder,
      ]),
      before,
    );
    if (round % 3 === 0) {
      await this.click(
        this.page.getByRole("button", { name: "Navigator", exact: true }),
      );
      await this.click(
        this.page.getByRole("button", { name: "Navigator", exact: true }),
      );
    }
  }
  async backendStorm(round) {
    const data = await this.snapshot(),
      ids = data.portraits.slice(0, 24).map((p) => p.id);
    await Promise.all(
      ids.map((id, index) =>
        this.call("power_edit", {
          action: {
            kind: "review",
            portraitId: id,
            projectId: null,
            rating: (index + round) % 6,
            decision: ["pick", "reject", "undecided"][index % 3],
            notes: `Round ${round} native burst Ω`,
          },
        }),
      ),
    );
    this.count("concurrentWrites", null, ids.length);
    const before = data.portraits
      .filter((p) => ids.slice(0, 3).includes(p.id))
      .map((p) => [p.id, p.sectionId]);
    await this.call("catalogue_tools", {
      action: {
        kind: "move",
        ids: ids.slice(0, 3),
        sectionId: "cream",
        beforeId: null,
      },
    });
    await this.call("catalogue_tools", { action: { kind: "undo" } });
    assert.deepEqual(
      (await this.snapshot()).portraits
        .filter((p) => ids.slice(0, 3).includes(p.id))
        .map((p) => [p.id, p.sectionId]),
      before,
    );
    this.count("moves");
    const unchanged = await this.fingerprint();
    await assert.rejects(
      this.call("save_portrait_image_bytes", {
        input: {
          id: ids[0],
          sectionId: "blush",
          displayName: "MUST NOT SAVE",
          notes: "",
          linkedFolderPath: null,
        },
        bytes: [0, 1, 2],
      }),
    );
    assert.equal(await this.fingerprint(), unchanged);
    this.count("rejectedInvalidImages");
    await this.reload();
  }
  async rooms() {
    await this.click(
      this.page.getByRole("button", { name: "Room", exact: true }),
    );
    await expect(this.page.locator(".room-page")).toBeVisible();
    for (const [, name] of themes) {
      await this.click(
        this.page.getByRole("button", { name: `Enter ${name}`, exact: true }),
      );
      await expect(this.page.locator(".tag-world")).toBeVisible();
      await this.page.mouse.wheel(0, 400);
      this.count("uiActions");
      await this.click(
        this.page.getByRole("button", { name: "← Back to Room", exact: true }),
      );
      this.count("roomVisits");
    }
    await this.click(
      this.page
        .locator(".room-topbar")
        .getByRole("button", { name: "Portraits", exact: true }),
    );
  }
  async note(round) {
    await this.click(
      this.page.getByRole("button", { name: "Notes", exact: true }),
    );
    const page = this.page.locator(".keep-notes-page");
    const create = page.getByRole("button", {
      name: "New checklist",
      exact: true,
    });
    await expect(create).toBeEnabled();
    const before = (await this.call("load_project_notes")).filter(
      (note) => note.title === "Stress note" && note.state === "active",
    );
    assert.ok(
      before.length <= 1,
      "The main stress fixture must have only one reusable note",
    );
    const editor = page.getByRole("button", {
      name: "Edit Stress note",
      exact: true,
    });
    await expect(editor).toHaveCount(before.length);
    if (before.length)
      await this.click(
        page.locator(`[data-note-id="${before[0].id}"] .note-card-content`),
      );
    else await this.click(create);
    await this.fill(
      this.page.getByLabel("Note title", { exact: true }),
      "Stress note",
    );
    await this.fill(
      this.page.getByLabel("Note text", { exact: true }),
      `Rapid save ${round} Ω\n${"Stress text. ".repeat(30)}`,
    );
    await this.fill(
      this.page.getByLabel("Note labels", { exact: true }),
      "Stress, Local",
    );
    const item = this.page
      .getByLabel("Checklist item", { exact: true })
      .first();
    if (await item.count()) await this.fill(item, `Round ${round}`);
    await this.click(
      this.page.getByRole("button", { name: "Close note", exact: true }),
    );
    await expect(
      this.page.getByRole("button", { name: "Edit Stress note", exact: true }),
    ).toBeVisible();
    const notes = await this.call("load_project_notes");
    const edited = notes.filter(
      (note) => note.title === "Stress note" && note.state === "active",
    );
    assert.equal(edited.length, 1, "A note edit must not create a duplicate");
    if (before.length)
      assert.equal(
        edited[0].id,
        before[0].id,
        "Note editing must preserve its stable ID",
      );
    assert.ok(edited[0].body.startsWith(`Rapid save ${round} Ω`));
    await this.click(
      this.page
        .locator(".keep-notes-page")
        .getByRole("button", { name: "Back to portraits", exact: true }),
    );
    this.count("noteEdits");
  }
  async desk(round) {
    await this.click(
      this.page.getByRole("button", { name: "Director’s Desk", exact: true }),
    );
    const desk = this.page.locator(".director-desk");
    await expect(desk.locator(".desk-directory")).toBeVisible();
    const before = await this.call("director_load");
    assert.ok(
      before.length <= 1,
      "The main stress fixture must have only one reusable board",
    );
    const existing = desk.locator(
      ".desk-board-list article > button:first-child",
    );
    await expect(existing).toHaveCount(before.length);
    if (before.length) await this.click(existing);
    else {
      await this.fill(
        desk.getByRole("textbox", { name: "New canvas name" }),
        "Stress board",
      );
      await this.click(
        desk.getByRole("button", { name: "Create canvas", exact: true }),
      );
    }
    const saved = () =>
      expect(
        desk.getByRole("status").filter({ hasText: "Saved locally" }),
      ).toBeVisible({ timeout: 30000 });
    await expect(desk.locator(".desk-canvas")).toBeVisible();
    let views = await this.call("director_load");
    assert.equal(
      views.length,
      1,
      "Opening a board must not create a duplicate",
    );
    if (before.length)
      assert.equal(
        views[0].document.id,
        before[0].document.id,
        "Board reopening must preserve its stable ID",
      );
    if (!views[0].document.nodes.length) {
      for (let i = 0; i < 2; i++) {
        await this.click(desk.locator(".desk-person-list button").nth(i));
        await saved();
      }
      await this.click(
        desk.getByRole("button", { name: "Add note", exact: true }),
      );
      await saved();
      await this.click(
        desk.getByRole("button", { name: "Add colour swatch", exact: true }),
      );
      await saved();
    }
    await this.click(
      desk.getByRole("button", { name: "Fit on Screen", exact: true }),
    );
    views = await this.call("director_load");
    const first = views[0].document.nodes[0],
      node = desk.locator(`[data-desk-node="${first.id}"]`);
    const b = await node.boundingBox();
    await this.page.mouse.move(b.x + 25, b.y + 12);
    await this.page.mouse.down();
    await this.page.mouse.move(
      b.x + 25 + (first.x > 0 ? -25 : 25),
      b.y + 12 + (first.y > 0 ? -11 : 11),
      {
        steps: 3,
      },
    );
    await this.page.mouse.up();
    this.count("uiActions", null, 5);
    await saved();
    assert.notEqual(
      (await this.call("director_load"))[0].document.nodes[0].x,
      first.x,
    );
    await this.click(desk.getByRole("button", { name: "Undo", exact: true }));
    await saved();
    assert.equal(
      (await this.call("director_load"))[0].document.nodes[0].x,
      first.x,
    );
    await this.click(desk.getByRole("button", { name: "Redo", exact: true }));
    await saved();
    const canvas = await desk.locator(".desk-canvas").boundingBox();
    await this.page.mouse.move(
      canvas.x + canvas.width * 0.6,
      canvas.y + canvas.height * 0.6,
    );
    await this.page.keyboard.down("Space");
    await this.page.mouse.down();
    await this.page.mouse.move(
      canvas.x + canvas.width * 0.7,
      canvas.y + canvas.height * 0.5,
      { steps: 6 },
    );
    await this.page.mouse.up();
    await this.page.keyboard.up("Space");
    await this.page.keyboard.down("Control");
    for (let n = 0; n < 6; n++)
      await this.page.mouse.wheel(0, n < 3 ? -100 : 100);
    await this.page.keyboard.up("Control");
    this.count("uiActions", null, 16);
    await this.click(
      desk.getByRole("button", { name: "Fit on Screen", exact: true }),
    );
    await this.click(
      desk.getByRole("button", { name: "Back to portraits", exact: true }),
    );
    this.count("boardEdits");
  }
  async appearance(round) {
    await this.click(
      this.page.getByRole("button", { name: "Customise", exact: true }),
    );
    const group = this.page.getByRole("group", {
      name: "Interface theme",
      exact: true,
    });
    await this.click(
      group.getByRole("button", {
        name: round % 2 ? "Light" : "Dark",
        exact: true,
      }),
    );
    await this.click(
      this.page
        .locator(".customise-nav")
        .getByRole("button", { name: "Portraits", exact: true }),
    );
    this.count("themeChanges");
    await this.click(
      this.page.getByRole("button", { name: "Review portraits", exact: true }),
    );
    const review = this.page.getByRole("dialog", {
      name: "Portrait review",
      exact: true,
    });
    await expect(review).toBeVisible();
    for (let n = 0; n < 20; n++)
      await this.key(n % 2 ? "ArrowLeft" : "ArrowRight");
    await this.key("Escape");
    await expect(review).toHaveCount(0);
    this.count("reviews");
  }
  async audit() {
    const data = await this.snapshot();
    assert.equal(data.portraits.length, 1000);
    assert.equal(new Set(data.portraits.map((p) => p.id)).size, 1000);
    assert.equal(
      await readFile(
        join(this.dataRoot, "Linked sentinel Ω", "DO-NOT-CHANGE.txt"),
        "utf8",
      ),
      "ORGANISATION isolated stress sentinel\n",
    );
    const managed = data.portraits.filter((p) => p.thumbnailPath);
    for (const p of managed) assert.ok((await stat(p.thumbnailPath)).size > 0);
    const mounted = await this.page
      .locator(".catalogue .portrait")
      .evaluateAll((els) => els.map((el) => el.dataset.portraitId));
    assert.equal(
      new Set(mounted).size,
      mounted.length,
      "Duplicate portrait IDs rendered in the catalogue",
    );
    assert.ok(
      mounted.length <= data.portraits.length,
      "Rendered cards exceed the catalogue",
    );
    this.count("audits");
    this.update({ visibleTheme: data.settings.ui_theme ?? "light" });
  }
  async cycle(round) {
    this.event("cycle", {
      round,
      randomState: this.rng?.state,
      stage: this.stage,
      viewport: await this.page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
      })),
    });
    await this.phase("20hz-button-assault", () => assault(this));
    await this.phase("paste-burst", () => this.pasteBurst(round));
    await this.phase("rollover-modes", () => this.namesAndModes(round));
    await this.phase("protected-delete-undo-redo", () => this.deletion());
    await this.phase("canvas-zoom-pan-search", () =>
      this.canvasAndSearch(round),
    );
    await this.phase("concurrent-native-writes", () =>
      this.backendStorm(round),
    );
    await this.phase("ten-themed-rooms", () => this.rooms());
    await this.phase("notes-autosave", () => this.note(round));
    await this.phase("director-canvas", () => this.desk(round));
    await this.phase("theme-and-review", () => this.appearance(round));
    await this.phase("state-audit", () => this.audit());
    if (this.stage === "images-and-deletion")
      for (let n = 0; n < 2; n++)
        await this.phase("image-stage-extra-pastes", () =>
          this.pasteBurst(round + n),
        );
    if (this.stage === "2d-rendering-and-navigation")
      for (let n = 0; n < 2; n++) {
        await this.phase("render-stage-canvas", () =>
          this.canvasAndSearch(round),
        );
        await this.phase("render-stage-desk", () => this.desk(round));
      }
    if (this.stage === "mixed-regressions") {
      await this.phase("mixed-native-burst", () => this.backendStorm(round));
      await this.phase("mixed-ui-assault", () => assault(this));
    }
    if (
      round === 1 ||
      round % 12 === 0 ||
      (this.stage === "images-and-deletion" && round % 3 === 0)
    )
      await this.phase("synthetic-image-corpus", () => images(this, round));
    if (round === 1 || round % 5 === 0)
      await this.phase("studio-tools-and-transactions", () =>
        tools(this, round),
      );
    if (round === 1 || round % 8 === 0)
      await this.phase("verified-backup", () => backup(this));
    if (this.optimized && (round === 1 || round % 3 === 0))
      await this.phase("native-window-resize", () => windowResize(this));
    if (this.stage === "seeded-chaos" || round % 4 === 0) {
      const order = [
        ["chaos-rooms", () => this.rooms()],
        ["chaos-canvas", () => this.canvasAndSearch(round)],
        ["chaos-notes", () => this.note(round)],
        ["chaos-desk", () => this.desk(round)],
        ["chaos-delete", () => this.deletion()],
      ];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng.next() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      this.event("chaos-order", {
        round,
        randomState: this.rng.state,
        order: order.map((o) => o[0]),
      });
      for (const [name, action] of order) await this.phase(name, action);
    }
    this.count("cycles");
  }
  async stop(force = false) {
    this.expectedExit = true;
    const child = this.child;
    if (child?.exitCode === null && child.signalCode === null) {
      if (force) child.kill();
      else {
        try {
          await this.call("plugin:window|close", { label: "main" }, 15000);
        } catch (error) {
          if (!/closed|destroyed|disconnected|Target page/.test(String(error)))
            this.event("close-request-error", { message: String(error) });
        }
      }
      for (
        let i = 0;
        i < 150 && child.exitCode === null && child.signalCode === null;
        i++
      )
        await sleep(100);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        throw new Error(
          "Graceful close timed out; only the owned stress process was terminated",
        );
      }
      if (!force)
        assert.equal(
          child.exitCode,
          0,
          "Normal app shutdown returned an error",
        );
    }
    await this.browser?.close();
    this.browser = null;
    this.nativeLog?.end();
    this.update({ appPid: null });
    await sleep(250);
  }
  async pendingPasteForClose() {
    const data = await this.snapshot(),
      boards = await this.call("director_load"),
      notes = await this.call("load_project_notes");
    const id = await this.page
      .locator(".catalogue .portrait")
      .first()
      .getAttribute("data-portrait-id");
    const bytes = Array.from(
      await readFile(join(this.dataRoot, "synthetic-images", "Eight K.png")),
    );
    await this.page.evaluate((bytes) => {
      window.__stressSamples[11] = bytes;
      window.__stressImage = 11;
    }, bytes);
    await this.card(id).focus();
    await this.key("Enter");
    const dialog = this.page.getByRole("dialog", {
      name: "Portrait profile",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await this.key("Control+v");
    await expect(
      dialog.getByRole("region", { name: "Profile photo", exact: true }),
    ).toHaveAttribute("aria-busy", "true");
    return {
      id,
      data,
      boards,
      notes,
      previous: data.portraits.find((p) => p.id === id).thumbnailPath,
    };
  }
  async capture(error) {
    await writeFile(
      join(this.root, `failure-${this.session}.json`),
      JSON.stringify(
        {
          error: String(error.stack ?? error),
          consoleErrors: this.consoleErrors,
          pid: this.child?.pid,
        },
        null,
        2,
      ),
    );
    try {
      if (this.verified && this.page && !this.page.isClosed())
        await this.page.screenshot({
          path: join(this.root, `failure-${this.session}.png`),
          timeout: 5000,
        });
    } catch (captureError) {
      this.event("capture-error", { error: String(captureError) });
    }
  }
}

export function integrity(dataRoot) {
  const db = new DatabaseSync(join(dataRoot, "catalogue.sqlite3"), {
    readOnly: true,
  });
  try {
    assert.deepEqual(
      db
        .prepare("PRAGMA integrity_check")
        .all()
        .map((r) => r.integrity_check),
      ["ok"],
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    return {
      portraits: db.prepare("SELECT count(*) AS n FROM portraits").get().n,
      hash: hash(
        JSON.stringify(
          db
            .prepare(
              "SELECT id,section_id,display_name,thumbnail_path,sort_order FROM portraits ORDER BY id",
            )
            .all(),
        ),
      ),
    };
  } finally {
    db.close();
  }
}
