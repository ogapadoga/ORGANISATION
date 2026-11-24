import { unlockDeleteWord } from "./delete-word-helper.mjs";
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

import { browserSession, normalized, verificationSession, verifyPage, workspace } from './verification-session.mjs';
const session = await verificationSession('catalogue');
const { base, library, exe, output } = session;
const runFile = promisify(execFile);
const pause = ms => new Promise(done => setTimeout(done, ms));
const hash = data => createHash('sha256').update(data).digest('hex');
const attempt = Date.now().toString(36);
const report = {status:'RUNNING', executable:exe, library, browserProfile:join(library,'EBWebView'), build:session.build, sha256:session.sha256, checks:[], screenshots:[], errors:[], notes:['Real release Tauri app and real native IPC. Dialog picker transport and OS Explorer dispatch are not automated. All data is generated or copied into disposable V3 fixtures.']};
let child, browser, page;
const save = () => writeFile(join(output,'native-results.json'),JSON.stringify(report,null,2));
const invoke = (command,args={}) => page.evaluate(({command,args}) => window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
const record = async (name, detail={}) => {report.checks.push({name,...detail});await save();console.log('PASS '+name);};
async function start() {
  const { env, endpoint, marker } = await browserSession(session.env);
  child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env});
  for(let i=0;i<200;i++) {
    if(child.exitCode!==null) throw Error('Native startup exited '+child.exitCode);
    try {if((await fetch(endpoint+'/json/version')).ok)break;}catch(error){if(!(error instanceof TypeError))throw error;}
    await pause(200);
  }
  browser=await chromium.connectOverCDP(endpoint);
  const attached=browser.contexts()[0].pages()[0];
  await verifyPage(attached, marker);
  page=attached;
  page.on('pageerror',error=>report.errors.push(String(error)));
  await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});
  report.pids??=[]; report.pids.push(child.pid);
}
async function requestClose() {
  const pid=child.pid;
  await runFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if ($p.ExecutablePath -ine '${exe.replaceAll("'","''")}' -or $p.ParentProcessId -ne ${process.pid}) { throw 'Owned process mismatch' }; if (-not (Get-Process -Id ${pid}).CloseMainWindow()) { throw 'Normal close refused' }`],{windowsHide:true});
}
async function waitForClose() {
  for(let i=0;i<100&&child.exitCode===null;i++)await pause(150);
  assert.equal(child.exitCode,0,'Fixture closes through normal application save barrier');
  await browser.close();browser=undefined;child=undefined;await pause(500);
}
async function close() {
  if(!child||child.exitCode!==null)return;
  await requestClose();
  await waitForClose();
}
async function shot(name,width=1520,height=940) {
  await page.setViewportSize({width,height});await pause(200);
  const file=join(output,name+'.png');await page.screenshot({path:file});report.screenshots.push(file);await save();
}
const nav = label => page.getByRole('complementary',{name:'Main navigation'}).getByRole('button',{name:label,exact:true});

try {
  await mkdir(output,{recursive:true});await access(exe);
  const input=join(base,'disposable originals');await mkdir(input,{recursive:true});
  const source=join(input,'Portrait sample.jpg');await copyFile(join(workspace,'demo/portraits/001.jpg'),source);
  const originalHash=hash(await readFile(source));
  const linked=join(input,"Linked folder O’Neil 空间");await mkdir(linked,{recursive:true});const sentinel=join(linked,'preserve.txt');await writeFile(sentinel,'Disposable linked files are preserved.');
  const sentinelHash=hash(await readFile(sentinel));
  const unmarked=join(base,'unmarked','com.local.organisation.v3');
  await assert.rejects(runFile(exe,[],{windowsHide:true,timeout:8000,env:{
    ...session.env,ORGANISATION_V3_ISOLATED_PROFILE:unmarked,
  }}),error=>error.code===2);
  await assert.rejects(()=>access(unmarked),error=>error.code==='ENOENT');
  await record('Unmarked storage is rejected before creating a profile');
  await start();
  await expect(page.getByRole('button',{name:'Image Viewer',exact:true})).toHaveCount(0);
  await assert.rejects(()=>invoke('open_image_viewer'),/not found/i);
  await record('Catalogue starts without an Image Viewer entry point or native launch command');
  await expect(nav('Notes')).toBeVisible();
  await expect(page.getByRole('button',{name:/Director.s Desk|Feedback/})).toHaveCount(0);
  for (const command of [
    'load_feedback','save_feedback','delete_feedback','move_feedback',
    'director_load','director_save','director_history','director_delete','director_image',
  ]) await assert.rejects(()=>invoke(command),/not found/i);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog',{name:'Quick search and commands'});
  await expect(palette).toBeVisible();
  for (const term of ['Feedback','Director’s Desk']) {
    await palette.getByRole('combobox').fill(term);
    await expect(palette.getByRole('option')).toHaveCount(0);
  }
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await record('Retired workspaces have no navigation, search actions or native commands');
  let data=await invoke('load_catalogue');assert.ok(data.portraits.length>=100);const initialCount=data.portraits.length;
  await record('release startup, real SQLite, and bundled demo images',{portraits:data.portraits.length});
  await page.getByRole('button',{name:'Reset view',exact:true}).click();
  await shot('catalogue-wide');
  assert.equal(await page.getByRole('textbox',{name:'Search portraits'}).count(),0);
  await page.getByRole('button',{name:'Powder',exact:true}).click();
  await expect(page.getByRole('region',{name:'Powder',exact:true})).toBeVisible();assert.equal(await page.getByRole('region').and(page.locator('.section')).count(),1);
  const addPortraitIn=async(section)=>{await page.getByRole("button",{name:"Section actions for "+section,exact:true}).click();await page.getByRole("button",{name:/^More section actions/}).click();await page.getByRole("menuitem",{name:"Add Portrait",exact:true}).click();};
  await addPortraitIn('Powder');
  const dialog=page.getByRole('dialog',{name:'Add portrait',exact:true});await expect(dialog.getByRole('combobox')).toHaveValue('powder');
  const fixtureName='V3 verification portrait '+attempt;await dialog.getByLabel('Name',{exact:true}).fill(fixtureName);
  await dialog.getByLabel('Linked folder',{exact:true}).fill(linked);await dialog.getByRole('textbox',{name:'Notes',exact:true}).fill('Created through the redesigned Add workflow.');
  await dialog.getByRole('button',{name:'Save portrait'}).click();await expect(dialog).not.toBeVisible();
  data=await invoke('load_catalogue');const portrait=data.portraits.find(p=>p.displayName===fixtureName);assert.ok(portrait);assert.equal(portrait.sectionId,'powder');
  await record('focus, no header search, column-menu Add Portrait, and native persistence');
  const inputRecord={id:portrait.id,displayName:fixtureName,sectionId:'powder',linkedFolderPath:linked,notes:portrait.notes};
  await invoke('save_portrait',{input:inputRecord,thumbnailSource:source});
  data=await invoke('load_catalogue');const photo=data.portraits.find(p=>p.id===portrait.id);assert.ok(normalized(photo.thumbnailPath).startsWith(normalized(library)+'\\'));assert.equal(hash(await readFile(source)),originalHash);
  await record('image import copies into V3-owned storage and preserves the original image');
  const tag=await invoke('save_tag',{input:{id:null,name:'V3 editorial collection '+attempt,description:'Disposable collection',themeId:'editorial',overrides:{},pinned:true}});
  await invoke('assign_tags',{portraitIds:[portrait.id],tagIds:[tag],mode:'add'});
  await invoke('catalogue_tools',{action:{kind:'move',ids:[portrait.id],sectionId:'blush',beforeId:null}});
  assert.equal((await invoke('load_catalogue')).portraits.find(p=>p.id===portrait.id).sectionId,'blush');
  await invoke('catalogue_tools',{action:{kind:'undo'}});assert.equal((await invoke('load_catalogue')).portraits.find(p=>p.id===portrait.id).sectionId,'powder');
  await invoke('catalogue_tools',{action:{kind:'redo'}});assert.equal((await invoke('load_catalogue')).portraits.find(p=>p.id===portrait.id).sectionId,'blush');
  await record('collection assignment and atomic move / Undo / Redo');
  const board=await invoke('save_board',{input:{...inputRecord,id:null,displayName:'V3 verification Board'},thumbnailSource:source,displayTitle:'Reference board'});assert.ok(board);
  const noteId=randomUUID();await invoke('save_project_note',{value:{id:noteId,title:'V3 local note',body:'A persistent note.',items:[],labels:['v3'],color:'lavender',pinned:false,state:'active',position:0,revision:0,updatedAt:0}});
  const project=randomUUID();await invoke('power_edit',{action:{kind:'project',id:project,name:'V3 shortlist '+attempt,notes:'Disposable project'}});
  await invoke('power_edit',{action:{kind:'members',projectId:project,ids:[portrait.id]}});
  await invoke('power_edit',{action:{kind:'review',portraitId:portrait.id,projectId:project,rating:4,decision:'pick',notes:'A candidate'}});
  assert.equal((await invoke('power_load')).projects.find(p=>p.id===project).name,'V3 shortlist '+attempt);
  await record('Boards, Notes and Studio project/candidate persistence');
  await page.evaluate(async () => {
    const originalFetch=window.fetch.bind(window);
    const state=window.settingsCloseCheck={value:'dark',entered:false,closeRequested:false};
    const internal=window.__TAURI_INTERNALS__;
    await internal.invoke('plugin:event|listen',{
      event:'tauri://close-requested',target:{kind:'Any'},
      handler:internal.transformCallback(()=>{state.closeRequested=true;}),
    });
    window.fetch=async(url,options)=>{
      if(decodeURIComponent(new URL(String(url)).pathname)==='/save_settings'
         && JSON.parse(options.body).values.ui_theme===state.value && !state.entered) {
        state.entered=true;
        await new Promise(done=>{state.release=done;});
      }
      return originalFetch(url,options);
    };
  });
  await page.getByRole('switch',{name:'Dark mode',exact:true}).click();
  await page.waitForFunction(()=>window.settingsCloseCheck.entered);
  await nav('Studio').click();
  await expect(nav('Catalogue')).toHaveAttribute('aria-current','page');
  assert.notEqual((await invoke('load_catalogue')).settings.ui_theme,'dark');
  await page.evaluate(()=>window.settingsCloseCheck.release());
  await expect(page.getByRole('heading',{name:'Studio tools'})).toBeVisible();
  assert.equal((await invoke('load_catalogue')).settings.ui_theme,'dark');
  await page.evaluate(()=>Object.assign(window.settingsCloseCheck,{value:'light',entered:false,release:null}));
  await page.getByRole('switch',{name:'Dark mode',exact:true}).click();
  await page.waitForFunction(()=>window.settingsCloseCheck.entered);
  await requestClose();
  await page.waitForFunction(()=>window.settingsCloseCheck.closeRequested);
  assert.equal(child.exitCode,null);
  assert.equal((await invoke('load_catalogue')).settings.ui_theme,'dark');
  await page.evaluate(()=>window.settingsCloseCheck.release());
  await waitForClose();
  await start();
  assert.equal((await invoke('load_catalogue')).settings.ui_theme,'light');
  await expect(page.getByRole('switch',{name:'Dark mode',exact:true})).not.toBeChecked();
  await record('View switching and native close both wait for an accepted write; latest preference survives restart');
  for(const [label,selector] of [['Collections','.tags-hub'],['Boards','.boards-page'],['Studio','.power-page'],['Appearance','.customise-page'],['Backups & recovery','.backup-page']]) {
    await nav(label).click();await expect(page.locator(selector)).toBeVisible();await expect(nav(label)).toHaveAttribute('aria-current','page');
    if(label==='Collections') {await shot('collections');await page.getByRole('button',{name:'Room'}).click();await expect(page.locator('.room-page')).toBeVisible();}
    if(label==='Studio')await shot('studio');
    if(label==='Appearance')await shot('appearance');
  }
  await shot('backups');
  await record('persistent navigation across Collections / Room / Boards / Studio / Appearance / Backups');
  const backup=await invoke('create_backup');assert.ok(normalized(backup.path).startsWith(normalized(library)+'\\'));assert.equal(backup.integrity,'verified');
  const transfer=join(base,'v2-roundtrip-'+attempt+'.organisation-backup');await invoke('export_backup',{id:backup.id,destination:transfer});
  const inspected=await invoke('inspect_backup',{path:transfer});assert.equal(inspected.portraitCount,initialCount+1);
  const merge=await invoke('restore_backup',{path:transfer,mode:'merge'});assert.equal(merge.portraitsAdded,0);
  await invoke('delete_portrait',{id:portrait.id});assert.equal(hash(await readFile(sentinel)),sentinelHash);
  const afterTrashMerge = await invoke('restore_backup', { path: transfer, mode: 'merge' });
  assert.equal(afterTrashMerge.portraitsAdded, 0);
  const mergedCatalogue = await invoke('load_catalogue');
  assert.ok(!mergedCatalogue.portraits.some(p => p.id === portrait.id));
  assert.ok(mergedCatalogue.workspace.trash.some(p => p.id === portrait.id));
  await record('Additive merge preserves a locally deleted portrait in Recently Deleted');
  const corrupt=join(base,'corrupt.organisation-backup');
  await writeFile(corrupt,'This fixture is deliberately not a valid archive.');
  const beforeFailedRestore=await invoke('load_catalogue');
  await assert.rejects(()=>invoke('restore_backup',{path:corrupt,mode:'replace'}));
  assert.deepEqual(await invoke('load_catalogue'),beforeFailedRestore);
  await record('Invalid replacement archive leaves the active catalogue unchanged');
  const restored=await invoke('restore_backup',{path:transfer,mode:'replace'});assert.ok(restored.safetyBackup);
  data=await invoke('load_catalogue');assert.ok(data.portraits.some(p=>p.id===portrait.id));assert.equal(hash(await readFile(sentinel)),sentinelHash);assert.equal(hash(await readFile(source)),originalHash);
  await record('verified backup export/inspect, idempotent merge, delete safety, and Replace restore');
  await nav('Catalogue').click();await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible();
  await page.getByRole('button',{name:'ALL',exact:true}).click();await page.getByRole('button',{name:'Reset view',exact:true}).click();
  await shot('catalogue-compact',1180,720);
  assert.equal(await page.getByRole('button',{name:'Add portrait',exact:true}).count(),0);
  await nav('Catalogue').click();await page.getByRole('button',{name:'Collapse sidebar'}).click();await expect(page.getByRole('button',{name:'Expand sidebar'})).toBeVisible();await shot('catalogue-collapsed',1180,720);await page.getByRole('button',{name:'Expand sidebar'}).click();
  await page.getByRole('switch',{name:'Dark mode',exact:true}).click();await shot('catalogue-dark',1520,940);await page.getByRole('switch',{name:'Dark mode',exact:true}).click();
  await record('1180×720 layout, collapsed rail and dark appearance');
  await close();await start();data=await invoke('load_catalogue');assert.ok(data.portraits.some(p=>p.id===portrait.id));assert.ok((await invoke('load_project_notes')).some(n=>n.id===noteId));assert.ok((await invoke('load_boards')).some(b=>b.id===board));
  assert.equal(hash(await readFile(sentinel)),sentinelHash);
  const originalPortraits = (await invoke("load_catalogue")).portraits;
  const pageNav = () =>
    page.getByRole("navigation", { name: "Catalogue pages" });
  await pageNav()
    .getByRole("button", { name: "New page", exact: true })
    .click();
  const newPage = page.getByRole("dialog", { name: "New catalogue page" });
  await newPage.getByLabel("Page name").fill("Casting shortlist");
  await newPage.getByRole("button", { name: "Remove column 3" }).click();
  await newPage
    .getByRole("button", { name: "+ Add colour column", exact: true })
    .click();
  await newPage.getByRole("textbox", { name: "Column 3 name" }).fill("Slate");
  await newPage.getByLabel("Colour for column 3").fill("#aab8ca");
  await newPage
    .getByRole("button", { name: "+ Add colour column", exact: true })
    .click();
  await newPage.getByRole("textbox", { name: "Column 4 name" }).fill("Rose");
  await shot("catalogue-page-column-setup", 1180, 720);
  await newPage.getByRole("button", { name: "Create page" }).click();
  const activeTab = () => pageNav().locator("[aria-current=page]");
  await expect(activeTab()).toHaveText("Casting shortlist");
  await expect(page.locator(".catalogue-title > span")).toHaveText(
    "0 portraits",
  );
  await expect(
    page.getByRole("region", { name: "Cream", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Rose", exact: true }),
  ).toBeVisible();
  await pageNav()
    .getByRole("button", { name: "Add colour column", exact: true })
    .click();
  const addColumn = page.getByRole("dialog", { name: "Add colour column" });
  await addColumn.getByRole("textbox", { name: "Column name" }).fill("Gold");
  await addColumn.getByLabel("Colour for column 1").fill("#f1dfae");
  await addColumn
    .getByRole("button", { name: "Add column", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Gold", exact: true }),
  ).toBeVisible();
  const beforeImport = await invoke("load_catalogue");
  const pageId = beforeImport.settings.active_catalogue_page;
  const pageSections = beforeImport.sections.filter((s) =>
    s.id.startsWith(pageId + "--"),
  );
  assert.equal(pageSections.length, 5);
  const originalColumn = pageSections.find((s) => s.name === "Slate");
  const target = pageSections.find((s) => s.name === "Gold");
  assert.equal(originalColumn.color.toLowerCase(), "#aab8ca");
  assert.equal(target.color.toLowerCase(), "#f1dfae");
  const inboxFolder = join(base, 'saved-inbox');
  await mkdir(inboxFolder);
  await copyFile(source, join(inboxFolder, 'sample.png'));
  const inbox = await invoke('power_scan', {root: inboxFolder, sectionId: originalColumn.id, batchId: null});
  const importJob = randomUUID();
  const result = await invoke("import_portrait_batch", {
    jobId: importJob,
    items: [
      {
        key: randomUUID(),
        input: {
          id: null,
          sectionId: originalColumn.id,
          displayName: "Imported on page two",
          linkedFolderPath: null,
          notes: "",
        },
        source: { kind: "path", path: source },
      },
    ],
  });
  assert.equal(result.results[0].status, "saved", result.results[0].error);
  await invoke("control_image_import", { jobId: importJob, action: "finish" });
  const imported = result.results[0].id;
  await page.reload();
  await expect(page.locator(".catalogue-title > span")).toHaveText(
    "1 portrait",
  );
  await pageNav()
    .getByRole("button", { name: "Main catalogue", exact: true })
    .click();
  await expect(page.locator(".catalogue-title > span")).toHaveText(
    originalPortraits.length + " portraits",
  );
  await pageNav().getByRole("button", { name: "Casting shortlist" }).click();
  await expect(activeTab()).toHaveText("Casting shortlist");
  await shot("catalogue-pages-compact", 1180, 720);
  const sectionFocus = page.getByRole("navigation", { name: "Section focus" });
  await sectionFocus
    .getByRole("button", { name: "Slate", exact: true })
    .click({ button: "right" });
  await page
    .getByRole("menuitem", { name: "Delete column", exact: true })
    .click();
  await unlockDeleteWord(page);
  const deleteColumn = page.getByRole("dialog", { name: "Delete column?" });
  await expect(
    deleteColumn.getByRole("button", { name: "Delete column", exact: true }),
  ).toBeDisabled();
  await deleteColumn.getByLabel("Destination column").selectOption(target.id);
  await deleteColumn
    .getByRole("button", { name: "Delete column", exact: true })
    .click();
  await expect(deleteColumn).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Slate", exact: true }),
  ).toHaveCount(0);
  const afterDelete = await invoke("load_catalogue");
  assert.equal(
    afterDelete.portraits.find((p) => p.id === imported).sectionId,
    target.id,
  );
  await record(
    "custom page setup, fifth column added later, and populated column removed by moving its portrait",
  );
  await close();
  await start();
  await expect(activeTab()).toHaveText("Casting shortlist");
  const reopenedInbox = (await invoke('power_load')).intake_batches.find(b => b.id === inbox);
  assert.equal(reopenedInbox.section_id, target.id);
  assert.equal(hash(await readFile(join(inboxFolder, 'sample.png'))), originalHash);
  await record('Saved Studio intake follows a deleted column to the chosen destination after reopening');
  const archive = await invoke("create_backup");
  const scopedDelete = await invoke("delete_all_portraits", {
    scope: { kind: "category", id: target.id },
    password: "jjk66nkn",
    expectedIds: [imported],
  });
  assert.equal(scopedDelete.deletedCount, 1);
  assert.deepEqual(
    (await invoke("load_catalogue")).portraits,
    originalPortraits,
  );
  await invoke("restore_backup", { path: archive.path, mode: "replace" });
  const recovered = await invoke("load_catalogue");
  assert.equal(recovered.settings.active_catalogue_page, pageId);
  assert.equal(
    recovered.portraits.find((p) => p.id === imported).sectionId,
    target.id,
  );
  assert.deepEqual(recovered.pages, beforeImport.pages);
  assert.deepEqual(recovered.sections, afterDelete.sections);
  await record(
    "named page creation, independent import and clearing, switching, restart and backup recovery",
  );
  await close();
  await record('normal close and full process restart retain portraits, Boards and Notes');
  assert.deepEqual(report.errors,[]);report.status='PASS';await save();
} catch(error) {
  report.status='FAIL';report.failure=String(error.stack??error);console.error(error);
  if(page)try{await shot('failure');}catch{}
  if(page)try{await page.evaluate(()=>window.settingsCloseCheck?.release?.());}catch{}
  if(child)try{await close();}catch(closeError){report.closeFailure=String(closeError);}
  await save();process.exitCode=1;
}
