import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
assert.equal(root.toLowerCase(), 'c:\\codex\\organisation-v2');
const [version, label, mode] = process.argv.slice(2);
const gridMode = mode === 'grid';
assert.match(version, /^0\.3\.\d+$/);
assert.match(label, /^(baseline|cache|updated)$/);
const exe = join(root, 'evidence/verification/organisation-v2-verification.exe');
const identity = JSON.parse(execFileSync(exe, ['--build-identity'], { encoding: 'utf8', windowsHide: true }));
assert.equal(identity.version, version);
const folder = join(root, 'test-data/image-viewer/benchmark', randomUUID());
const results = { version, label, photos: gridMode ? 1200 : 24, dimensions: '3600 × 2400', runs: [] };
await mkdir(folder, { recursive: true });
execFileSync('python', ['-c', `
from PIL import Image
from pathlib import Path
import sys
folder = Path(sys.argv[1])
count = int(sys.argv[2])
width = 4 if count > 24 else 2
for index in range(count):
    destination = folder / f'Photo {index + 1:0{width}d}.jpg'
    if count > 24 and index >= 8:
        destination.hardlink_to(folder / f'Photo {(index % 8) + 1:04d}.jpg')
        continue
    photo = Image.effect_noise((1200, 800), 35 + index).convert('RGB')
    photo.resize((3600, 2400), Image.Resampling.BILINEAR).save(destination, quality=92)
`, folder, String(results.photos)], { windowsHide: true });
const launchFolder = gridMode ? join(folder, 'landing') : folder;
if (gridMode) await mkdir(launchFolder);

const port = 9586;
const cdp = `http://127.0.0.1:${port}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function measure() {
  assert.equal(await fetch(cdp + '/json/version').then(() => true, () => false), false);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(ORGANISATION_|WEBVIEW2_)/i.test(key)));
  const child = spawn(exe, ['--image-viewer', launchFolder], {
    env: { ...env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
    stdio: 'ignore', windowsHide: true,
  });
  let browser;
  try {
    for (let i = 0; i < 160; i++) {
      assert.equal(child.exitCode, null);
      if (await fetch(cdp + '/json/version').then(response => response.ok, () => false)) break;
      await pause(150);
    }
    browser = await chromium.connectOverCDP(cdp);
    const page = browser.contexts()[0].pages()[0];
    const address = page.getByLabel('Folder address', { exact: true });
    await expect(address).toHaveValue(launchFolder, { timeout: 20000 });
    if (gridMode) {
      await page.getByRole('button', { name: 'Edit folder address', exact: true }).click();
      await address.fill(folder);
      const firstFour = page.waitForFunction(() => {
        const tiles = [...document.querySelectorAll('.iv-tile[data-viewer-image-id]')].slice(0, 4);
        return tiles.length === 4 && tiles.every(tile => {
          const img = tile.querySelector('img');
          return img?.complete && img.naturalWidth > 0;
        })
          ? performance.now() : false;
      });
      const start = await page.evaluate(() => performance.now());
      await address.press('Enter');
      const firstFourMs = Math.round(await (await firstFour).jsonValue() - start);
      const grid = page.getByLabel('Image folder browser');
      const mountedAtStart = await grid.locator('[data-viewer-image-id]').count();
      const paged = (await page.getByRole('button', { name: 'Next page' }).count()) > 0;
      if (paged) return { firstFourMs, mountedAtStart, paged };
      const bottomStart = await grid.evaluate(element => {
        const time = performance.now();
        element.scrollTop = element.scrollHeight;
        return time;
      });
      const last = await page.waitForFunction(() => {
        const img = document.querySelector('.iv-tile[aria-label="Photo 1200.jpg"] img');
        return img?.complete && img.naturalWidth > 0 ? performance.now() : false;
      }).catch(async error => {
        console.error(await grid.evaluate(element => ({
          top: element.scrollTop, height: element.scrollHeight, viewport: element.clientHeight,
          tiles: [...element.querySelectorAll('[data-viewer-image-id]')]
            .map(tile => [tile.getAttribute('aria-label'), !!tile.querySelector('img')]),
          error: document.querySelector('.iv-error')?.textContent,
        })));
        throw error;
      });
      return {
        firstFourMs, mountedAtStart, paged,
        jumpToLastPreviewMs: Math.round(await last.jsonValue() - bottomStart),
        mountedAtEnd: await grid.locator('[data-viewer-image-id]').count(),
      };
    }
    // Time a separate copy so the automatic grid load cannot warm these keys.
    const metrics = await page.evaluate(async ({ folder, count }) => {
      const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
      const listing = await invoke('viewer_load', { path: folder });
      const start = performance.now();
      const previews = await invoke('viewer_thumbnails', {
        ids: listing.entries.slice(0, count).map(entry => entry.id), generation: listing.generation,
      });
      return { thumbnailMs: Math.round(performance.now() - start), decoded: previews.filter(preview => preview.data).length };
    }, { folder: join(folder, 'timed'), count: results.photos });
    assert.equal(metrics.decoded, results.photos);
    await page.getByRole('button', { name: 'Refresh folder', exact: true }).click();
    await page.getByRole('button', { name: 'Photo 01.jpg', exact: true }).dblclick();
    const stage = page.getByLabel('Fullscreen image');
    const image = stage.locator('img');
    await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    await stage.hover();
    const transitions = [];
    for (let index = 2; index <= 7; index++) {
      await pause(400);
      const before = await page.evaluate(() => performance.now());
      const name = `Photo ${String(index).padStart(2, '0')}.jpg`;
      const painted = page.waitForFunction(expected => {
        const img = document.querySelector('.iv-stage img');
        return img?.alt === expected && img.complete && img.naturalWidth > 0 ? performance.now() : false;
      }, name);
      await page.mouse.wheel(0, 120);
      transitions.push(Math.round(await (await painted).jsonValue() - before));
    }
    return { ...metrics, fullscreenMs: transitions };
  } finally {
    if (child.exitCode === null) {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}'; if ($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}) {throw 'Unexpected process'}; if (-not (Get-Process -Id ${child.pid}).CloseMainWindow()) {throw 'Close refused'}`],
      { windowsHide: true });
      for (let i = 0; i < 100 && child.exitCode === null; i++) await pause(100);
      assert.equal(child.exitCode, 0);
    }
    if (browser) await browser.close();
  }
}

if (!gridMode) await mkdir(join(folder, 'timed'));
for (let i = 1; !gridMode && i <= results.photos; i++) {
  const name = `Photo ${String(i).padStart(2, '0')}.jpg`;
  await writeFile(join(folder, 'timed', name), await readFile(join(folder, name)));
}
for (let i = 0; i < 2; i++) {
  results.runs.push(await measure());
  console.log(results.runs.at(-1));
}
await writeFile(join(root, 'evidence/image-viewer', `performance-${gridMode ? 'grid-' : ''}${label}.json`), JSON.stringify(results, null, 2));
