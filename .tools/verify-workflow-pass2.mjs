import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const root = resolve(import.meta.dirname, '..');
assert.equal(root.toLowerCase(), 'c:\\codex\\organisation-v2');
const exe = join(root, 'evidence/verification/organisation-v2-verification.exe');
const output = join(root, 'evidence/verification/pass2-native.json');
const fixture = join(root, 'test-data/workflow-pass2', randomUUID());
const endpoint = 'http://127.0.0.1:9583';
const run = promisify(execFile), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = {status:'RUNNING', executable:exe, checks:[], errors:[], notes:[
  'Real Windows Tauri UI, native commands, SQLite, backup/restore and normal close.',
  'Controlled IPC gates hold real responses; missing-folder errors are real and no picker or Explorer dispatch is required. No arbitrary delays are used to create race orderings.',
  'Only disposable V2 storage and folders under test-data/workflow-pass2 are used. No user clipboard or linked folders are changed.'
]};
let child, browser, page, backup;
const save = () => writeFile(output, JSON.stringify(report,null,2));
const check = async name => {report.checks.push(name);await save();console.log('PASS '+name);};
const invoke = (command,args={}) => page.evaluate(({command,args}) => window.__workflowAudit.native(command,args),{command,args});
const nav = name => page.getByRole('complementary',{name:'Main navigation'}).getByRole('button',{name,exact:false});
const arm = (command, mode='hold-after', value=null) => page.evaluate(({command,mode,value})=>{
  window.__workflowAudit.gate={command,mode,value,entered:false,released:false};
},{command,mode,value});
const entered = () => page.waitForFunction(()=>window.__workflowAudit.gate?.entered);
const release = () => page.evaluate(()=>{window.__workflowAudit.gate.release();});
async function close() {
  if (!child || child.exitCode!==null) return;
  await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Wrong owned process'};if(-not(Get-Process -Id ${child.pid}).CloseMainWindow()){throw 'Normal close refused'}`],{windowsHide:true});
  for(let i=0;i<200 && child.exitCode===null;i++) await pause(150);
  assert.equal(child.exitCode,0,'The verification app must close normally');
  if(browser) {await browser.close();browser=undefined;}
}
try {
  await mkdir(fixture,{recursive:true});
  const sentinel=join(fixture,'preserve.txt');await writeFile(sentinel,'Disposable folder must remain unchanged');
  const hash=data=>createHash('sha256').update(data).digest('hex');
  const beforeHash=hash(await readFile(sentinel));
  let busy=false;try{busy=(await fetch(endpoint+'/json/version')).ok;}catch{}
  assert.equal(busy,false,'Verification debug port must be unused');
  report.build=JSON.parse((await run(exe,['--build-identity'],{windowsHide:true})).stdout);
  assert.equal(report.build.version,'0.3.29');
  const env={...process.env};
  for(const key of Object.keys(env))if(key.startsWith('ORGANISATION_')||key.startsWith('WEBVIEW2_'))delete env[key];
  child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9583 --host-resolver-rules=MAP * ~NOTFOUND'}});
  for(let i=0;i<200;i++) {if(child.exitCode!==null)throw Error('App exited '+child.exitCode);try{if((await fetch(endpoint+'/json/version')).ok)break;}catch{}await pause(150);}
  browser=await chromium.connectOverCDP(endpoint);page=browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>report.errors.push(String(e)));
  await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});
  await page.evaluate(()=>{
    const originalInvoke=window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
    const originalFetch=window.fetch.bind(window);
    const state=window.__workflowAudit={gate:null,events:[],direct:false,native:(command,args)=>{
      state.direct=true;
      try{return originalInvoke(command,args);}finally{state.direct=false;}
    }};
    window.fetch=async(url,init)=>{
      if(state.direct)return originalFetch(url,init);
      const command=decodeURIComponent(new URL(String(url)).pathname.replace(/^\//,''));
      let args;try{args=JSON.parse(init?.body);}catch{}
      state.events.push({command,args});
      const gate=state.gate;
      if(!gate || gate.command!==command || gate.entered)return originalFetch(url,init);
      gate.entered=true;
      const reply=(value,status='ok')=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json','Tauri-Response':status}});
      if(gate.mode==='fail')return reply('Controlled refresh failure','error');
      const response=gate.mode==='picker' ? reply(gate.value) : await originalFetch(url,init);
      await new Promise(resolve=>{gate.release=()=>{gate.released=true;resolve();};});
      return response;
    };
  });
  backup=await invoke('create_backup');
  assert.ok(backup.path.toLowerCase().includes('organisation-v2\\test-data\\native-v2\\'),'Storage must be isolated');
  const suffix=randomUUID().slice(0,8), seed='CSV target '+suffix, added='CSV added '+suffix;
  await page.getByRole('button',{name:'Add portrait',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'Add portrait',exact:true});
  await dialog.getByLabel('Name',{exact:true}).fill(seed);
  await dialog.getByRole('textbox',{name:'Notes',exact:true}).fill('Original notes');
  await dialog.getByRole('button',{name:'Save portrait'}).click();await expect(dialog).not.toBeVisible();
  const target=(await invoke('load_catalogue')).portraits.find(p=>p.displayName===seed);assert.ok(target);
  await nav('Studio').click();await page.getByRole('tab',{name:'Spreadsheet',exact:true}).click();
  await page.getByText('Paste CSV text',{exact:true}).click();
  await page.getByLabel('CSV text').fill(`id,name\n,${added}\n${target.id},${seed} updated`);
  await page.getByRole('button',{name:'Load pasted CSV'}).click();
  await page.getByRole('button',{name:'Preview 2 rows'}).click();
  await page.getByLabel('Apply this reviewed batch of 2 rows').check();
  await invoke('save_portrait',{input:{id:target.id,displayName:seed,sectionId:target.sectionId,linkedFolderPath:null,notes:'Concurrent notes to preserve',tagIds:target.tagIds},thumbnailSource:null});
  const before=(await invoke('load_catalogue')).workspace.history.length;
  await page.getByRole('button',{name:'Apply spreadsheet',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Preview again');
  await expect(page.getByRole('button',{name:'Preview 2 rows'})).toBeEnabled();
  let snapshot=await invoke('load_catalogue');
  assert.equal(snapshot.portraits.find(p=>p.id===target.id).notes,'Concurrent notes to preserve');
  assert.equal(snapshot.portraits.filter(p=>p.displayName===added).length,0);
  assert.equal(snapshot.workspace.history.length,before);
  await check('Same-name metadata conflict rejects the whole CSV batch; newer notes survive and no new portrait or history entry remains');

  await page.getByRole('button',{name:'Preview 2 rows'}).click();
  await page.getByLabel('Apply this reviewed batch of 2 rows').check();
  const attempts=await page.evaluate(()=>window.__workflowAudit.events.filter(e=>e.command==='power_edit'&&e.args?.action?.kind==='sheet').length);
  await arm('power_edit');await page.getByRole('button',{name:'Apply spreadsheet',exact:true}).click();await entered();
  await expect.poll(()=>page.evaluate(()=>typeof window.__workflowAudit.gate.release)).toBe('function');
  await expect(page.getByRole('button',{name:'Preview 2 rows'})).toBeDisabled();
  await expect(page.getByLabel('Map Name',{exact:true})).toBeDisabled();
  await expect(page.getByLabel('New portrait destination')).toBeDisabled();
  await page.getByRole('button',{name:'Apply spreadsheet',exact:true}).evaluate(button=>button.click());
  snapshot=await invoke('load_catalogue');
  assert.equal(snapshot.portraits.filter(p=>p.displayName===added).length,1);
  assert.equal(snapshot.portraits.find(p=>p.id===target.id).notes,'Concurrent notes to preserve');
  assert.equal(snapshot.workspace.history.length,before+1);
  await release();await expect(page.getByRole('status').filter({hasText:'Saved 2 spreadsheet rows.'})).toBeVisible();
  assert.equal(await page.evaluate(()=>window.__workflowAudit.events.filter(e=>e.command==='power_edit'&&e.args?.action?.kind==='sheet').length),attempts+1);
  await check('Re-preview recovers in place; held commit acknowledgement locks editing and repeated Apply does not duplicate the batch');

  await nav('Catalogue').click();await page.keyboard.press('Control+z');
  await expect.poll(async()=> (await invoke('load_catalogue')).portraits.filter(p=>p.displayName===added).length).toBe(0);
  snapshot=await invoke('load_catalogue');
  assert.equal(snapshot.portraits.find(p=>p.id===target.id).displayName,seed);
  assert.equal(snapshot.portraits.find(p=>p.id===target.id).notes,'Concurrent notes to preserve');
  await page.keyboard.press('Control+y');
  await expect.poll(async()=> (await invoke('load_catalogue')).portraits.filter(p=>p.displayName===added).length).toBe(1);
  await check('Catalogue keyboard Undo/Redo reverses only the spreadsheet batch and preserves the preceding edit');

  const boardId=await invoke('save_board',{input:{id:null,displayName:'Missing folder '+suffix,sectionId:'blush',linkedFolderPath:join(fixture,'missing'),notes:'Old board notes'},thumbnailSource:null,displayTitle:'Old title'});
  await nav('Boards').click();await expect(page.getByRole('option',{name:'Missing folder '+suffix,exact:true})).toBeVisible();
  await arm('open_folder');await page.getByRole('option',{name:'Missing folder '+suffix,exact:true}).dblclick();await entered();
  await expect.poll(()=>page.evaluate(()=>typeof window.__workflowAudit.gate.release)).toBe('function');
  const newer={id:boardId,displayName:'Fresh folder '+suffix,sectionId:'blush',linkedFolderPath:join(fixture,'missing'),notes:'New board notes'};
  await invoke('save_board',{input:newer,thumbnailSource:null,displayTitle:'Fresh title'});await release();
  dialog=page.getByRole('dialog',{name:'Edit item',exact:true});await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Full name',{exact:true})).toHaveValue(newer.displayName);
  await expect(dialog.getByLabel('Display title',{exact:true})).toHaveValue('Fresh title');
  await expect(dialog.getByRole('textbox',{name:'Notes',exact:true})).toHaveValue(newer.notes);
  await dialog.getByRole('button',{name:'Save item',exact:true}).click();await expect(dialog).not.toBeVisible();
  const board=(await invoke('load_boards')).find(b=>b.id===boardId);
  assert.equal(board.notes,newer.notes);assert.equal(board.displayTitle,'Fresh title');
  await check('A real missing-folder error delivered after a concurrent Board edit opens and saves fresh metadata');

  await arm('open_folder');await page.getByRole('option',{name:newer.displayName,exact:true}).dblclick();await entered();
  await expect.poll(()=>page.evaluate(()=>typeof window.__workflowAudit.gate.release)).toBe('function');
  await invoke('delete_board',{id:boardId});await release();
  await expect(page.getByText('This item no longer exists. The view has been refreshed.',{exact:true})).toBeVisible();
  await expect(page.getByRole('dialog',{name:'Edit item',exact:true})).not.toBeVisible();
  assert.equal((await invoke('load_boards')).filter(b=>b.id===boardId).length,0);
  await check('A deleted Board is not reopened or recreated by a delayed folder-open error');
  await page.screenshot({path:join(root,'evidence/verification/pass2-native.png')});
  assert.deepEqual(report.errors,[]);
  await invoke('restore_backup',{path:backup.path,mode:'replace'});backup=null;
  assert.equal(hash(await readFile(sentinel)),beforeHash);
  await close();await check('Disposable catalogue restored, linked sentinel unchanged, and native app closed normally');
  report.status='PASS';await save();
} catch(error) {
  report.status='FAIL';report.failure=String(error.stack??error);console.error(error);
  if(page)try{await page.screenshot({path:join(root,'evidence/verification/pass2-native-failure.png')});}catch{}
  if(page)try{await page.evaluate(()=>window.__workflowAudit?.gate?.release?.());if(backup)await invoke('restore_backup',{path:backup.path,mode:'replace'});}catch(error){report.cleanupFailure=String(error);}
  try{await close();}catch(error){report.closeFailure=String(error);}
  await save();process.exitCode=1;
}
