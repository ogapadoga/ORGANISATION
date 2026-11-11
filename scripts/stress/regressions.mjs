import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { readFile, writeFile, readdir, lstat, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import {
  project,
  scoped,
  directory,
  hash,
  requireCapturedBuild,
} from "./support.mjs";

export const suites = [
  "feedback",
  "dark-mode",
  "photos-per-row",
  "group-selection",
  "director",
  "keep-notes",
  "catalogue-tools",
  "power-upgrade",
  "room",
  "room-background",
  "tag-order",
  "profile-tags",
  "profile",
  "jpg-import",
  "boards",
  "category-rename",
  "delete-category",
  "delete-all",
  "cursor-menu",
  "drag-insertion",
  "fit-screen",
  "reset-frame",
  "reset-view",
  "pan-momentum",
  "momentum-panel",
  "pan-runway",
  "scrubby-zoom",
  "canvas-bounds",
  "canvas-scrollbars",
  "toolkit-scale",
  "unlinked-cue",
  "zoom-pan",
  "zoom-stability",
  "wheel-size",
  "zen-mode",
  "style-audit",
  "editorial",
  "redesign",
  "browsing-tools",
  "categories",
];
async function assertNoLinks(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    let info;
    try {
      info = await lstat(full);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    if (info.isSymbolicLink())
      throw new Error("Refusing fixture cleanup through a filesystem link");
    if (entry.isDirectory()) await assertNoLinks(full);
  }
}
export async function regression({
  root,
  manifest,
  state,
  index,
  event,
  update,
  count,
}) {
  const name = suites[index % suites.length],
    original = join(project, "scripts", `native-${name}.mjs`);
  await requireCapturedBuild(manifest.binary);
  let source = await readFile(original, "utf8");
  assert.ok(
    !/crop-clipboard|Set-Clipboard|execFileSync\(/i.test(source),
    "This suite needs global clipboard/native picker or Explorer interaction; do not silently run it on the user's desktop",
  );
  const dir = await directory(join(root, "regressions", `${index}-${name}`)),
    data = await directory(join(dir, "fixtures")),
    evidence = await directory(join(dir, "evidence"));
  source = source
    .replaceAll("test-data/", data.replaceAll("\\", "/") + "/")
    .replaceAll("evidence/", evidence.replaceAll("\\", "/") + "/");
  source = source.replace(
    /from\s+(["'])(\.\.?\/[^"']+)\1/g,
    (_all, _quote, relative) =>
      "from " +
      JSON.stringify(pathToFileURL(join(dirname(original), relative)).href),
  );
  let wrapped = false;
  source = source.replace(
    /import\s*\{[^}]*\}\s*from\s*["']node:child_process["'];?/g,
    (match) => {
      if (!/\bspawn\b/.test(match)) return match;
      wrapped = true;
      return match.replace(/\bspawn\b/, "spawn as __stressOriginalSpawn");
    },
  );
  assert.ok(
    wrapped,
    "Cannot safely adapt this suite's native process launcher",
  );
  if (name === "feedback") {
    const closing = /const requestClose = async \(\) => \{[\s\S]*?\n      \};/;
    assert.ok(
      closing.test(source),
      "Feedback close probe shape changed; review the adapter",
    );
    source = source.replace(
      closing,
      `const requestClose=async()=>{try{await invoke('plugin:window|close',{label:'main'});}catch(error){if(!/closed|destroyed|disconnected|Target page/.test(String(error)))throw error;}};`,
    );
  }
  const legacyDelete =
    !source.includes("delete-word-helper.mjs") &&
    !source.includes("Type Delete to continue");
  const prefix = nativeSpawnPrefix(data, manifest);
  const module = join(dir, `native-${name}.mjs`);
  const guard = `import {chromium as __stressBrowserType} from '@playwright/test';
const __stressConnect=__stressBrowserType.connectOverCDP.bind(__stressBrowserType);
__stressBrowserType.connectOverCDP=async(...args)=>{const browser=await __stressConnect(...args);try{const context=browser.contexts()[0],page=context.pages()[0];await page.locator('#root > *').first().waitFor();await page.waitForFunction(()=>document.readyState==='complete'&&!!window.__TAURI_INTERNALS__?.invoke);const title=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:window|title',{label:'main'}));if(title!=='ORGANISATION — ISOLATED STRESS TEST')throw new Error('Unrelated CDP endpoint refused');await context.setOffline(true);${legacyDelete ? `await (await import(${JSON.stringify(pathToFileURL(join(project, "scripts", "delete-word-helper.mjs")).href)})).installDeleteWordHandler(page);` : ""}return browser;}catch(error){await browser.close();throw error;}};
`;
  await writeFile(module, guard + prefix + source);
  const log = createWriteStream(join(dir, "output.log"));
  update({ phase: `native-regression:${name}` });
  event("regression-start", {
    name,
    index,
    sourceSHA256: hash(await readFile(original)),
  });
  const child = spawn(process.execPath, [module], {
    cwd: project,
    windowsHide: true,
    env: { ...process.env, ORGANISATION_STRESS_NO_EXTERNAL_APPS: "1" },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  child.on("message", (message) => {
    if ("appPid" in message)
      update({
        appPid: message.appPid,
        appParentPid: message.appParentPid ?? null,
      });
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  let timedOut = false;
  const watchdog = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 300000);
  const result = await new Promise((resolve, reject) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    child.once("error", reject);
  });
  clearTimeout(watchdog);
  log.end();
  event("regression-exit", { name, index, ...result, timedOut });
  assert.equal(
    timedOut,
    false,
    `Native regression ${name} stalled; preserve its process/evidence for investigation`,
  );
  assert.equal(
    result.code,
    0,
    `Native regression ${name} failed; see ${join(dir, "output.log")}`,
  );
  // Existing tests generate their own disposable catalogues. Remove only a verified fixture tree after PASS.
  await assertNoLinks(data);
  scoped(root, data);
  try {
    await rm(data, {
      recursive: true,
      force: true,
      maxRetries: 12,
      retryDelay: 250,
    });
  } catch (error) {
    if (!["EBUSY", "EPERM", "ENOTEMPTY"].includes(error.code)) throw error;
    event("fixture-cleanup-deferred", { path: data, error: String(error) });
    count("deferredFixtureCleanups");
  }
  count("nativeRegressionSuites");
  state.regressions ??= {};
  state.regressions[name] = (state.regressions[name] ?? 0) + 1;
  update({ appPid: null });
}

export function nativeSpawnPrefix(data, manifest) {
  return `import {mkdirSync as __smkdir,writeFileSync as __swrite} from 'node:fs';\nimport {resolve as __sresolve,relative as __srelative,isAbsolute as __sabsolute} from 'node:path';\nfunction spawn(binary,args,options){\nconst root=__sresolve(options?.env?.ORGANISATION_DATA_DIR??'');const relative=__srelative(${JSON.stringify(data)},root);if(!relative||relative.startsWith('..')||__sabsolute(relative))throw new Error('Regression data root escaped its isolated directory');\n__smkdir(root,{recursive:true});__swrite(__sresolve(root,'.stress-isolation.json'),JSON.stringify({purpose:'organisation-stress-test',applicationIdentity:'com.local.organisation.stresstest',runId:${JSON.stringify(manifest.id)}}));\noptions.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=(options.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS??'')+' --remote-debugging-address=127.0.0.1 --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion';\nconst child=__stressOriginalSpawn(${JSON.stringify(manifest.binary)},args,options);globalThis.process.send?.({appPid:child.pid,appParentPid:globalThis.process.pid});child.once('exit',()=>globalThis.process.send?.({appPid:null}));return child;}\n`;
}
