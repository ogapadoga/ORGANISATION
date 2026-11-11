import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, readdir, access, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { browserSession, normalized, verificationSession, verifyPage, workspace } from '../scripts/verification-session.mjs';
const fixture=await verificationSession('viewer');
const {exe, library, output:out}=fixture;
const media=join(library,'viewer-fixtures');
const folder=join(media,"Photos O'Neil 空间");
fixture.env.ORGANISATION_V3_VIEWER_FIXTURE=join(folder,'Batch');
const run=promisify(execFile),pause=ms=>new Promise(r=>setTimeout(r,ms));
const report={status:'RUNNING',build:fixture.build,sha256:fixture.sha256,library,checks:[],errors:[],screenshots:[]};
const sessions=[];
const invoke=(page,command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
async function snapshot(path){const result={};for(const entry of await readdir(path,{withFileTypes:true})){const file=join(path,entry.name);if(entry.isDirectory())Object.assign(result,await snapshot(file));else result[file]=createHash('sha256').update(await readFile(file)).digest('hex');}return result;}
async function start(args){
  const {env, endpoint, marker, port}=await browserSession(fixture.env);
  const child=spawn(exe,args,{windowsHide:true,stdio:'ignore',env});
  const session={child,port};sessions.push(session);
  for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error('Native startup exited '+child.exitCode);try{if((await fetch(endpoint+"/json/version")).ok)break;}catch{}await pause(150);}
  session.browser=await chromium.connectOverCDP(endpoint);session.page=session.browser.contexts()[0].pages()[0];await verifyPage(session.page,marker);session.page.on('pageerror',e=>report.errors.push(String(e)));return session;
}
async function close(session){
  const child=session.child;if(child.exitCode===null){await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Wrong owned process'};if(-not(Get-Process -Id ${child.pid}).CloseMainWindow()){throw 'Normal close refused'}`],{windowsHide:true});for(let i=0;i<180&&child.exitCode===null;i++)await pause(150);assert.equal(child.exitCode,0);}
  if(session.browser){await session.browser.close();session.browser=undefined;}
}
async function shot(page,name){const path=join(out,name+'.png');await page.screenshot({path});report.screenshots.push(path);}
const check=name=>{report.checks.push(name);console.log('PASS '+name);};
let catalogue,backup;
try{
  await run('python',['-X','utf8',join(workspace,'.tools/viewer-fixtures.py'),media],{windowsHide:true});
  await mkdir(out,{recursive:true});const before=await snapshot(folder);
  catalogue=await start([]);await expect(catalogue.page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});
  backup=await invoke(catalogue.page,'create_backup');assert.ok(normalized(backup.path).startsWith(normalized(library)+'\\'));
  await catalogue.page.getByRole('button',{name:'ALL',exact:true}).click();await catalogue.page.getByRole('button',{name:'Reset view',exact:true}).click();
  const viewer=await start([join(folder,'Portrait 01.jpg')]),page=viewer.page;
  await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(folder,{timeout:20000});
  await expect(page.getByRole('button',{name:'Portrait 01.jpg',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Portrait 01.jpg',exact:true}).locator('img')).toBeVisible({timeout:15000});
  assert.equal(await page.locator('.iv-files').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  await expect(page.getByText('Encapsulated PostScript',{exact:true})).toBeVisible();
  assert.equal(await page.locator('.archive-shell').count(),0);
  await assert.rejects(()=>invoke(page,'power_load'),/not found/i);
  await assert.rejects(() => invoke(page, 'viewer_copy_files', { ids: ['0'], generation: 0 }), /folder changed/i);
  await assert.rejects(() => invoke(page, 'viewer_paste_files', { generation: 0 }), /folder changed/i);
  check('Native file copy and paste reject stale folders before accessing the clipboard');
  check('Explorer-style file argument selects JPG in an independent light neutral folder viewer while catalogue is open');
  assert.ok(await page.locator('.iv-files img').evaluateAll(els=>els.length>0 && els.every(el=>{let node=el;while(node){if(getComputedStyle(node).filter.includes('grayscale'))return false;node=node.parentElement;}return true;})));
  const firstImage = page.getByRole('button', { name: 'Portrait 01.jpg', exact: true });
  const secondImage = page.getByRole('button', { name: 'Portrait 02.png', exact: true });
  const thirdImage = page.getByRole('button', { name: 'Portrait 03.webp', exact: true });
  await page.keyboard.down('Control');
  await secondImage.click();
  await thirdImage.click();
  await expect(page.getByText(/3 selected/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete pictures', exact: true })).toBeEnabled();
  await secondImage.click();
  await page.keyboard.up('Control');
  await expect(firstImage).toHaveAttribute('aria-pressed', 'true');
  await expect(secondImage).toHaveAttribute('aria-pressed', 'false');
  await expect(thirdImage).toHaveAttribute('aria-pressed', 'true');
  await firstImage.click();
  await expect(thirdImage).toHaveAttribute('aria-pressed', 'false');
  check('Ctrl+click adds and removes thumbnails and enables Delete for the selection');
  const gridSize = page.getByLabel('Thumbnail size');
  await gridSize.press('Home');
  await expect(gridSize).toHaveValue('120');
  const firstBox = await firstImage.boundingBox();
  const secondBox = await secondImage.boundingBox();
  const thirdBox = await thirdImage.boundingBox();
  await page.mouse.move(secondBox.x + 20, secondBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(thirdBox.x + 35, thirdBox.y + 45, { steps: 10 });
  await expect(page.locator('.iv-marquee')).toBeVisible();
  await expect(page.getByText(/2 selected/)).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.iv-marquee')).toHaveCount(0);
  await expect(secondImage).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.down('Control');
  await page.mouse.move(firstBox.x + 20, firstBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + 65, firstBox.y + 65, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.getByText(/3 selected/)).toBeVisible();
  await page.mouse.move(firstBox.x + 20, firstBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + 65, firstBox.y + 65, { steps: 6 });
  await expect(page.getByText(/1 selected/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByText(/3 selected/)).toBeVisible();
  await expect(page.getByLabel('Fullscreen image')).toHaveCount(0);
  for (let i = 0; i < 5; i++) await gridSize.press('ArrowRight');
  await expect(gridSize).toHaveValue('220');
  check('Drag selection highlights multiple images, Ctrl+drag adds and Escape cancels without losing the selection');
  await page.getByRole('button',{name:'Portrait 01.jpg',exact:true}).dblclick();
  await expect(page.getByLabel('Fullscreen image')).toBeVisible();
  await expect.poll(()=>invoke(page,'plugin:window|is_fullscreen')).toBe(true);
  await expect.poll(()=>page.locator('.iv-stage img').evaluate(el=>el.complete&&el.naturalWidth>0)).toBe(true);
  assert.equal(await page.locator('.iv-stage').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
  await pause(2000);await shot(page,'black-fullscreen');
  const stage = page.getByLabel('Fullscreen image');
  const stageImage = stage.locator('img');
  await stage.hover();
  await page.mouse.wheel(0, 120);
  await expect(stageImage).toHaveAttribute('alt', 'Portrait 02.png');
  await page.mouse.wheel(0, -120);
  await expect(stageImage).toHaveAttribute('alt', 'Portrait 01.jpg');
  const fullscreenPixelRatio = await page.evaluate(() => devicePixelRatio);
  await page.keyboard.down('Control');
  try {
    await page.mouse.wheel(0, -120);
    await expect(stageImage).toHaveAttribute('style', /scale\(1.12\)/);
  } finally {
    await page.keyboard.up('Control');
  }
  await expect(stageImage).toHaveAttribute('alt', 'Portrait 01.jpg');
  assert.equal(await page.evaluate(() => devicePixelRatio), fullscreenPixelRatio);
  await expect.poll(() => invoke(page, 'plugin:window|is_fullscreen')).toBe(true);
  check('Fullscreen wheel advances and goes back through pictures, and Ctrl+wheel zooms the image');
  await page.keyboard.press('0');
  const zoomMenu = page.getByRole('menu', { name: 'Actions for Zoom', exact: true });
  await stage.click({ button: 'right' });
  await expect(zoomMenu).toBeVisible();
  assert.deepEqual(await zoomMenu.getByRole('menuitem').allTextContents(), ['Zoom In', 'Zoom Out']);
  await zoomMenu.getByRole('menuitem', { name: 'Zoom In', exact: true }).click();
  await expect(stageImage).toHaveAttribute('style', /scale\(1.25\)/);
  const stageBounds = await stage.boundingBox();
  await stage.click({ button: 'right', position: { x: stageBounds.width - 3, y: stageBounds.height - 3 } });
  await expect(zoomMenu).toBeVisible();
  assert.equal(await zoomMenu.evaluate(menu => {
    const bounds = menu.getBoundingClientRect();
    return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
  }), true);
  await zoomMenu.getByRole('menuitem', { name: 'Zoom Out', exact: true }).click();
  await expect(stageImage).toHaveAttribute('style', /scale\(1\)/);
  await stage.click({ button: 'right' });
  await page.keyboard.press('Escape');
  await expect(zoomMenu).toBeHidden();
  await expect(stage).toBeVisible();
  await stage.click({ button: 'right' });
  await stage.click({ position: { x: 12, y: Math.round(stageBounds.height / 2) } });
  await expect(zoomMenu).toBeHidden();
  await expect(stageImage).toHaveAttribute('alt', 'Portrait 01.jpg');
  await expect.poll(() => invoke(page, 'plugin:window|is_fullscreen')).toBe(true);
  check('Fullscreen right-click opens Zoom In and Zoom Out, stays inside the viewport, and dismisses without leaving fullscreen');
  await page.keyboard.press('ArrowRight');await expect(page.locator('.iv-stage img')).toHaveAttribute('alt','Portrait 02.png');
  await expect.poll(()=>page.locator('.iv-stage img').evaluate(el=>el.complete&&el.naturalWidth>0)).toBe(true);
  await page.keyboard.press('ArrowRight');await expect(page.locator('.iv-stage img')).toHaveAttribute('alt','Portrait 03.webp');
  await expect.poll(()=>page.locator('.iv-stage img').evaluate(el=>el.complete&&el.naturalWidth>0)).toBe(true);
  await page.keyboard.press('+');assert.match(await page.locator('.iv-stage img').getAttribute('style'),/scale\(1.25\)/);
  await page.keyboard.press('0');assert.match(await page.locator('.iv-stage img').getAttribute('style'),/scale\(1\)/);
  await page.keyboard.press('Escape');await expect(page.getByLabel('Image folder browser')).toBeVisible();await expect.poll(()=>invoke(page,'plugin:window|is_fullscreen')).toBe(false);
  check('Real fullscreen, black background, decoded JPG/PNG/WebP, arrows, zoom, Fit and Escape');
  await page.getByRole('button',{name:'Portrait 01.jpg',exact:true}).dblclick();await expect(page.getByLabel('Fullscreen image')).toBeVisible();await page.locator('.iv-stage img').dblclick();await expect(page.getByLabel('Image folder browser')).toBeVisible();
  await page.getByRole('button',{name:'reference.eps',exact:true}).dblclick();await expect(page.getByRole('alert')).toContainText('listed for reference');await page.getByRole('button',{name:'Dismiss message'}).click();
  await page.getByRole('button',{name:'broken.jpg',exact:true}).dblclick();await expect(page.getByRole('alert')).toContainText(/invalid|supported image/);await page.getByRole('button',{name:'Dismiss message'}).click();
  check('Double-click returns from fullscreen; unsupported EPS and malformed JPG show recoverable messages');
  await page.getByLabel('Search folder').fill('Portrait 02');await expect(page.locator('.iv-tile')).toHaveCount(1);await page.getByLabel('Search folder').fill('');
  await expect(page.getByRole('combobox', { name: /^(File filter|Group files|Sort files)$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'reference.eps', exact: true })).toBeVisible();
  check('Viewer toolbar omits Filter, Group, and Sort while keeping search and file-type sections');
  await page.getByRole('button',{name:'Batch',exact:true}).dblclick();await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(join(folder,'Batch'));
  const firstBatchTile = page.getByRole('button', { name: 'Photo 000.jpg', exact: true });
  await page.getByRole('button', { name: 'Edit folder address', exact: true }).hover();
  await expect(firstBatchTile.locator('img')).toBeVisible({ timeout: 15000 });
  await expect(firstBatchTile).toHaveCSS('background-color', 'rgb(238, 238, 238)');
  await expect(firstBatchTile.locator('..')).toHaveCSS('gap', '1px');
  await shot(page, 'gray-thumbnail-grid');
  check('Picture thumbnails have a light-gray backing and one-pixel grid gaps');
  const batchGrid = page.getByLabel('Image folder browser');
  const sizeControl = page.getByLabel('Thumbnail size');
  const pixelRatio = await page.evaluate(() => devicePixelRatio);
  await expect(sizeControl).toHaveValue('220');
  await firstBatchTile.hover();
  await page.keyboard.down('Control');
  try {
    for (const size of [200, 180, 160, 140, 120, 120]) {
      await page.mouse.wheel(0, 100);
      await expect(sizeControl).toHaveValue(String(size));
    }
    await expect(firstBatchTile).toHaveCSS('width', '120px');
    for (const size of [140, 160, 180, 200, 220, 240, 260, 280, 280]) {
      await page.mouse.wheel(0, -100);
      await expect(sizeControl).toHaveValue(String(size));
    }
    await expect(firstBatchTile).toHaveCSS('width', '280px');
    for (const size of [260, 240, 220]) {
      await page.mouse.wheel(0, 100);
      await expect(sizeControl).toHaveValue(String(size));
    }
  } finally {
    await page.keyboard.up('Control');
  }
  assert.equal(await page.evaluate(() => devicePixelRatio), pixelRatio);
  assert.equal(await batchGrid.evaluate(grid => grid.scrollTop), 0);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => batchGrid.evaluate(grid => grid.scrollTop)).toBeGreaterThan(0);
  await expect(sizeControl).toHaveValue('220');
  await batchGrid.evaluate(grid => { grid.scrollTop = 0; });
  check('Ctrl+wheel resizes the thumbnail grid and slider within bounds, while plain wheel scrolls');
  const batchCanvas = await batchGrid.boundingBox();
  const batchFirst = await firstBatchTile.boundingBox();
  await page.mouse.move(batchFirst.x + 20, batchFirst.y + 20);
  await page.mouse.down();
  await page.mouse.move(batchCanvas.x + batchCanvas.width - 24, batchCanvas.y + batchCanvas.height - 5, { steps: 12 });
  await expect(page.getByText(/65 selected/)).toBeVisible({ timeout: 10000 });
  await page.mouse.up();
  await expect(page.getByText(/65 selected/)).toBeVisible();
  check('Drag selection scrolls at the grid edge and includes all 65 images across mounted and unmounted rows');
  await expect(page.getByRole('button',{name:'Photo 064.jpg',exact:true})).toBeInViewport();
  await expect(firstBatchTile).toHaveCount(0);
  assert.ok(await page.locator('.iv-tile').count() < 65);
  check('Continuous thumbnail grid reaches the last image and mounts only nearby rows');
  await page.getByRole('button',{name:'Back',exact:true}).click();await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(folder);await page.getByRole('button',{name:'Forward',exact:true}).click();await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(join(folder,'Batch'));
  const breadcrumbBar = page.getByRole('navigation', { name: 'Folder path' });
  const ancestor = breadcrumbBar.getByRole('button', { name: folder.split('\\').at(-1), exact: true });
  await expect(breadcrumbBar.getByRole('button', { name: 'C:', exact: true })).toHaveAttribute('title', 'C:\\');
  await expect(breadcrumbBar.getByRole('button', { name: 'Batch', exact: true })).toHaveAttribute('aria-current', 'location');
  await ancestor.hover();
  await expect(ancestor).toHaveCSS('background-color', 'rgb(222, 222, 222)');
  await shot(page, 'folder-breadcrumbs');
  await ancestor.click();
  await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(folder);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(join(folder, 'Batch'));
  check('Clickable folder breadcrumbs use neutral hover, navigate directly to ancestors, and participate in Back history');
  await page.getByRole('button',{name:'Parent folder',exact:true}).click();await expect(page.getByLabel('Folder address', { exact: true })).toHaveValue(folder);
  check('Search, scoped folders and Back/Forward/Parent');
  const reference=join(media,'Reference folder');await mkdir(reference,{recursive:true});await copyFile(join(folder,'Portrait 01.jpg'),join(reference,'Portrait.jpg'));await copyFile(join(folder,'reference.eps'),join(reference,'reference.eps'));
  await page.getByRole('button', { name: 'Edit folder address', exact: true }).click();
  await expect(page.getByLabel('Folder address', { exact: true })).toBeFocused();
  await page.getByLabel('Folder address', { exact: true }).fill(reference);await page.getByLabel('Folder address', { exact: true }).press('Enter');await expect(page.getByRole('button',{name:'Portrait.jpg',exact:true}).locator('img')).toBeVisible({timeout:15000});await shot(page,'folder-browser');
  await expect(breadcrumbBar.getByRole('button', { name: 'Reference folder', exact: true })).toHaveAttribute('aria-current', 'location');
  await close(viewer);
  const reopened = await start(['--image-viewer']);
  const recentPage = reopened.page;
  const startup = join(folder, 'Batch');
  await expect(recentPage.getByLabel('Folder address', { exact: true })).toHaveValue(startup, { timeout: 20000 });
  await expect(recentPage.getByRole('button', { name: 'Photo 000.jpg', exact: true }).locator('img')).toBeVisible();
  check('An ordinary viewer launch opens its configured startup folder even after browsing another folder');
  const recentToggle = recentPage.getByRole('button', { name: 'Recent folders', exact: true });
  const recentList = recentPage.getByRole('list', { name: 'Recently opened folders' });
  await recentToggle.click();
  await expect(recentList).toBeVisible();
  const recentButtons = recentList.getByRole('button');
  const recentPaths = await recentButtons.evaluateAll((buttons) => buttons.map((button) => button.title));
  assert.deepEqual(recentPaths.slice(0, 3), [startup, reference, folder]);
  assert.equal(new Set(recentPaths).size, recentPaths.length);
  await shot(recentPage, 'recent-folders');
  await recentList.getByRole('button', { name: folder, exact: true }).click();
  await expect(recentPage.getByLabel('Folder address', { exact: true })).toHaveValue(folder);
  await expect(recentList).toBeHidden();
  await recentToggle.click();
  await expect(recentButtons.first()).toHaveAttribute('title', folder);
  await recentToggle.press('Escape');
  await expect(recentList).toBeHidden();
  const navigator = recentPage.getByRole('complementary', { name: 'Folder navigator' });
  await expect(navigator.getByRole('heading', { name: 'Folders', exact: true })).toBeVisible();
  await expect(navigator.getByRole('button', { name: 'Pictures', exact: true })).toBeVisible();
  await navigator.getByText('This PC', { exact: false }).click();
  await expect(navigator.getByRole('button', { name: 'C:', exact: true })).toBeVisible();
  const fixtureName = folder.split('\\').at(-1);
  await navigator.getByRole('button', { name: `Expand ${fixtureName}`, exact: true }).click();
  const batchFolder = navigator.getByRole('button', { name: 'Batch', exact: true });
  await expect(batchFolder).toBeVisible();
  await expect(navigator.getByRole('button', { name: 'Portrait 01.jpg', exact: true })).toHaveCount(0);
  const paneBounds = await navigator.boundingBox();
  const gridBounds = await recentPage.getByLabel('Image folder browser').boundingBox();
  assert.ok(paneBounds.x + paneBounds.width <= gridBounds.x + 1);
  const addressAligned = async () => {
    const addressBar = await recentPage.locator('.iv-address-row form').boundingBox();
    const thumbnailSurface = await recentPage.locator('.iv-grid-surface').boundingBox();
    return Math.abs(addressBar.x - thumbnailSurface.x);
  };
  await expect.poll(addressAligned).toBeLessThanOrEqual(1);
  await shot(recentPage, 'folder-navigator');
  await batchFolder.click();
  await expect(recentPage.getByLabel('Folder address', { exact: true })).toHaveValue(join(folder, 'Batch'));
  await expect(navigator.getByRole('button', { name: 'Batch', exact: true })).toHaveAttribute('aria-current', 'location');
  await expect(recentPage.getByRole('button', { name: 'Photo 000.jpg', exact: true })).toBeVisible();
  await navigator.getByRole('button', { name: 'Hide folders' }).click();
  await expect(navigator).toBeHidden();
  await expect.poll(addressAligned).toBeLessThanOrEqual(1);
  await recentPage.getByRole('button', { name: 'Folders', exact: true }).click();
  await expect(navigator).toBeVisible();
  await expect.poll(addressAligned).toBeLessThanOrEqual(1);
  check('Address bar aligns with the thumbnail surface with the folder navigator shown or hidden');
  check('Folder navigator shows libraries and drives, expands fixture folders, opens thumbnails, and can be hidden and restored');
  const previewRoot = join(media, 'Folder previews');
  const previewFolders = [
    ['Four pictures', ['Portrait 01.jpg', 'Portrait 02.png', 'Portrait 03.webp', 'Batch/Photo 000.jpg', 'Batch/Photo 001.jpg'], 4],
    ['Two pictures', ['Portrait 02.png', 'Portrait 03.webp'], 2],
    ['One picture', ['broken.jpg', 'Portrait 01.jpg', 'reference.eps'], 1],
    ['Empty folder', [], 0],
  ];
  for (const [name, files] of previewFolders) {
    const destination = join(previewRoot, name);
    await mkdir(destination, { recursive: true });
    for (const file of files) await copyFile(join(folder, file), join(destination, file.split('/').at(-1)));
  }
  const nested = join(previewRoot, 'One picture', 'Nested');
  await mkdir(nested, { recursive: true });
  await copyFile(join(folder, 'Portrait 02.png'), join(nested, 'Nested.png'));
  const previewsBefore = await snapshot(previewRoot);
  await recentPage.getByRole('button', { name: 'Edit folder address', exact: true }).click();
  await recentPage.getByLabel('Folder address', { exact: true }).fill(previewRoot);
  await recentPage.getByLabel('Folder address', { exact: true }).press('Enter');
  const browserGrid = recentPage.getByLabel('Image folder browser');
  for (const [name, , count] of previewFolders) {
    const mosaic = browserGrid.getByRole('button', { name, exact: true }).locator('.iv-folder-mosaic');
    await expect(mosaic).toBeVisible();
    await expect.poll(() => mosaic.locator('img').evaluateAll(images =>
      images.filter(image => image.complete && image.naturalWidth > 0).length,
    ), { timeout: 15000 }).toBe(count);
    await expect(mosaic.locator('img')).toHaveCount(count);
  }
  await shot(recentPage, 'folder-previews');
  await browserGrid.getByRole('button', { name: 'One picture', exact: true }).dblclick();
  await expect(recentPage.getByLabel('Folder address', { exact: true })).toHaveValue(join(previewRoot, 'One picture'));
  await expect(browserGrid.getByRole('button', { name: 'Portrait 01.jpg', exact: true }).locator('img')).toBeVisible();
  assert.deepEqual(await snapshot(previewRoot), previewsBefore);
  check('Folder tiles show up to four real image previews, skip nested and invalid files, and stay plain for empty folders');
  const psdRoot = join(media, 'Photoshop previews');
  await mkdir(join(psdRoot, 'PSD collection'), { recursive: true });
  const u16 = value => { const result = Buffer.alloc(2); result.writeUInt16BE(value); return result; };
  const u32 = value => { const result = Buffer.alloc(4); result.writeUInt32BE(value); return result; };
  const header = Buffer.concat([Buffer.from('8BPS'), u16(1), Buffer.alloc(6), u16(3), u32(24), u32(32), u16(8), u16(3)]);
  const psd = (resources, image) => Buffer.concat([header, u32(0), u32(resources.length), resources, u32(0), image]);
  const jpeg = await readFile(join(folder, 'Portrait 01.jpg'));
  const resource = Buffer.concat([u32(1), Buffer.alloc(16), u32(jpeg.length), u16(24), u16(1), jpeg]);
  const resourceBlock = Buffer.concat([Buffer.from('8BIM'), u16(1036), u16(0), u32(resource.length), resource, Buffer.alloc(resource.length % 2)]);
  const planes = Buffer.concat([Buffer.alloc(32 * 24, 220), Buffer.alloc(32 * 24, 65), Buffer.alloc(32 * 24, 32)]);
  const packBits = Buffer.concat([
    Buffer.concat(Array.from({ length: 24 * 3 }, () => u16(2))),
    Buffer.concat([220, 65, 32].flatMap(value => Array.from({ length: 24 }, () => Buffer.from([225, value])))),
  ]);
  const psdFiles = [
    ['Both.psd', psd(resourceBlock, Buffer.concat([u16(0), planes]))],
    ['Embedded.psd', psd(resourceBlock, Buffer.alloc(0))],
    ['Raw.PSD', psd(Buffer.alloc(0), Buffer.concat([u16(0), planes]))],
    ['RLE.psd', psd(Buffer.alloc(0), Buffer.concat([u16(1), packBits]))],
    ['ZIP.psd', psd(Buffer.alloc(0), Buffer.concat([u16(2), deflateSync(planes)]))],
  ];
  for (const [name, data] of psdFiles) await writeFile(join(psdRoot, name), data);
  await copyFile(join(psdRoot, 'ZIP.psd'), join(psdRoot, 'PSD collection', 'ZIP.psd'));
  await writeFile(join(psdRoot, 'Broken.psd'), Buffer.from('8BPS'));
  await writeFile(join(psdRoot, 'Reference.eps'), 'EPS reference');
  const psdBefore = await snapshot(psdRoot);
  await recentPage.getByRole('button', { name: 'Edit folder address', exact: true }).click();
  await recentPage.getByLabel('Folder address', { exact: true }).fill(psdRoot);
  await recentPage.getByLabel('Folder address', { exact: true }).press('Enter');
  for (const [name] of psdFiles) {
    const preview = browserGrid.getByRole('button', { name, exact: true }).locator('img');
    await expect(preview).toBeVisible({ timeout: 15000 });
    await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  await expect(browserGrid.getByRole('button', { name: 'Broken.psd', exact: true })).toHaveAttribute('title', /does not contain a readable preview/);
  await expect(browserGrid.getByRole('button', { name: 'PSD collection', exact: true }).locator('.iv-folder-mosaic img')).toHaveCount(1);
  assert.deepEqual(await snapshot(psdRoot), psdBefore);
  check('PSD tiles show embedded JPEG, raw, RLE, and ZIP previews, handle malformed files, and feed folder mosaics');
  const psdStage = recentPage.getByLabel('Fullscreen image');
  for (const [name] of psdFiles) {
    await browserGrid.getByRole('button', { name, exact: true }).dblclick();
    await expect.poll(() => invoke(recentPage, 'plugin:window|is_fullscreen')).toBe(true);
    const image = psdStage.locator('img');
    await expect(image).toHaveAttribute('alt', name);
    await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(image).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    if (name === 'Both.psd') {
      assert.equal(await image.evaluate(img => img.naturalWidth), 32);
      assert.equal(await image.evaluate(img => getComputedStyle(img.parentElement).backgroundColor), 'rgb(0, 0, 0)');
      await recentPage.keyboard.press('Equal');
      await expect(image).toHaveAttribute('style', /scale\(1\.25\)/);
      await expect(image).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    }
    await recentPage.keyboard.press('Escape');
    await expect(psdStage).toHaveCount(0);
  }
  await browserGrid.getByRole('button', { name: 'Broken.psd', exact: true }).dblclick();
  await expect(recentPage.getByRole('alert')).toContainText('does not contain a readable preview');
  await expect(psdStage).toHaveCount(0);
  await recentPage.getByRole('button', { name: 'Dismiss message', exact: true }).click();
  assert.deepEqual(await snapshot(psdRoot), psdBefore);
  check('PSD opens on black in native fullscreen, prefers the saved composite, falls back to embedded previews, and zooms without changing source files');
  const letterRoot = join(media, 'Letter navigation');
  const folderNames = [
    ...Array.from({ length: 47 }, (_, index) => `00 Fixture ${index}`),
    'Aardvark',
    'Acorn',
    'Azure',
  ];
  for (const name of folderNames) await mkdir(join(letterRoot, name), { recursive: true });
  await recentPage.getByRole('button', { name: 'Edit folder address', exact: true }).click();
  await recentPage.getByLabel('Folder address', { exact: true }).fill(letterRoot);
  await recentPage.getByLabel('Folder address', { exact: true }).press('Enter');
  await expect(recentPage.getByLabel('Folder address', { exact: true })).toHaveValue(letterRoot);
  const folderGroup = browserGrid.getByRole('button', { name: /Folders.*50 items/ });
  await folderGroup.click();
  await expect(folderGroup).toHaveAttribute('aria-expanded', 'false');
  for (const [key, name] of [['a', 'Aardvark'], ['Shift+A', 'Acorn'], ['a', 'Azure'], ['a', 'Aardvark']]) {
    await recentPage.keyboard.press(key);
    const tile = browserGrid.getByRole('button', { name, exact: true });
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expect(tile).toBeFocused();
    await expect(tile).toBeInViewport({ ratio: 0.5 });
  }
  const searchFolders = recentPage.getByLabel('Search folder');
  await searchFolders.press('a');
  await expect(searchFolders).toHaveValue('a');
  await expect(browserGrid.getByRole('button', { name: 'Aardvark', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await searchFolders.fill('');
  await searchFolders.blur();
  await recentPage.keyboard.press('a');
  await expect(browserGrid.getByRole('button', { name: 'Acorn', exact: true })).toBeFocused();
  await recentPage.keyboard.press('Enter');
  await expect(recentPage.getByLabel('Folder address', { exact: true })).toHaveValue(join(letterRoot, 'Acorn'));
  check('Letter keys reveal distant matching folders, wrap to the first match, and leave search typing alone');
  const raceFolder=join(media,'Decode race');
  await recentPage.getByRole('button',{name:'Edit folder address',exact:true}).click();
  const raceAddress=recentPage.getByLabel('Folder address',{exact:true});
  await raceAddress.fill(raceFolder);
  await raceAddress.press('Enter');
  await browserGrid.getByRole('button',{name:'A.jpg',exact:true}).dblclick();
  const raceImage=recentPage.locator('.iv-stage img');
  await expect(raceImage).toHaveAttribute('src',/^data:/);
  await recentPage.evaluate(()=>{
    const original=HTMLImageElement.prototype.decode;
    const gate=window.viewerDecodeCheck={entered:false,settled:false};
    HTMLImageElement.prototype.decode=function(){
      const decoded=original.call(this);
      if(!this.src.startsWith('data:') && decodeURIComponent(this.src).replaceAll('\\','/').endsWith('/A.jpg') && !gate.entered) {
        return decoded.then(()=>new Promise(done=>{
          gate.entered=true;
          gate.release=()=>{done();gate.settled=true;};
        }));
      }
      return decoded;
    };
  });
  await recentPage.keyboard.press('+');
  await expect(raceImage).toHaveCSS('transform','matrix(1.25, 0, 0, 1.25, 0, 0)');
  await recentPage.waitForFunction(()=>window.viewerDecodeCheck.entered,{},{timeout:10000});
  await recentPage.keyboard.press('0');
  await recentPage.keyboard.press('ArrowRight');
  await expect(raceImage).toHaveAttribute('alt','B.png');
  await expect(raceImage).toHaveAttribute('src',/^data:/);
  await recentPage.keyboard.press('+');
  await expect(raceImage).toHaveAttribute('src',/B\.png$/);
  await recentPage.evaluate(()=>window.viewerDecodeCheck.release());
  await expect(raceImage).toHaveAttribute('alt','B.png');
  await expect(raceImage).toHaveAttribute('src',/B\.png$/);
  await recentPage.keyboard.press('0');
  await expect(raceImage).toHaveAttribute('src',/^data:/);
  await recentPage.keyboard.press('Escape');
  check('A late original decode cannot displace the current fullscreen picture after Fit and rapid navigation');
  await close(reopened);
  check('Recent folders persist after restarting, appear newest first without duplicates, and reopen from the address bar');
  await catalogue.page.getByRole('button',{name:'Image Viewer',exact:true}).click();
  let opened=[];for(let i=0;i<40;i++){const result=await run('powershell.exe',['-NoProfile','-Command',`Get-CimInstance Win32_Process -Filter 'ParentProcessId=${catalogue.child.pid}' | Where-Object {$_.ExecutablePath -ieq '${exe}' -and $_.CommandLine -like '*--image-viewer*'} | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress`],{windowsHide:true});opened=result.stdout.trim()?JSON.parse(result.stdout):[];opened=Array.isArray(opened)?opened:[opened];if(opened.length)break;await pause(200);}
  assert.equal(opened.length,1);await pause(1500);await run('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${opened[0].ProcessId}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${catalogue.child.pid}){throw 'Wrong viewer child'};if(-not(Get-Process -Id $p.ProcessId).CloseMainWindow()){throw 'Viewer close refused'}`],{windowsHide:true});
  check('V3 sidebar launches a separate viewer process without disturbing the open catalogue');
  const card=catalogue.page.locator('.portrait').first();await card.click();await catalogue.page.getByRole('button',{name:'Review photo',exact:true}).click();
  const photo=catalogue.page.locator('.review-stage img');await expect(photo).toBeVisible();await photo.dblclick();await expect(catalogue.page.locator('.portrait-review')).toHaveClass(/review-cinema/);await expect.poll(()=>invoke(catalogue.page,'plugin:window|is_fullscreen')).toBe(true);
  assert.equal(await catalogue.page.locator('.review-stage').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');await catalogue.page.keyboard.press('Escape');await expect(catalogue.page.locator('.portrait-review')).not.toHaveClass(/review-cinema/);await expect.poll(()=>invoke(catalogue.page,'plugin:window|is_fullscreen')).toBe(false);await catalogue.page.getByRole('button',{name:'Close review',exact:true}).click();
  check('Existing portrait review double-clicks into black fullscreen and Escape restores review');
  await access(join(library,'image-viewer/caches/viewer-thumbnails-v1.sqlite3'));
  check('Viewer thumbnail cache is created in isolated V3 cache storage');
  assert.deepEqual(await snapshot(folder),before);await assert.rejects(()=>access(join(library,'image-viewer/catalogue.sqlite3')));
  assert.deepEqual(report.errors,[]);check('All browsed fixture bytes preserved; viewer has no catalogue database or frontend errors');report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);process.exitCode=1;console.error(error);}
finally{
  if(catalogue?.page&&backup){await invoke(catalogue.page,'restore_backup',{path:backup.path,mode:'replace'}).catch(e=>report.errors.push(String(e)));await pause(1000);}
  for(const session of [...sessions].reverse()){try{await close(session);}catch(error){report.errors.push(String(error));report.status='FAIL';process.exitCode=1;}}
  await writeFile(join(out,'native-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
