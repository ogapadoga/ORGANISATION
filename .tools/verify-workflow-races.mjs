import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

import { browserSession, normalized, verificationSession, verifyPage } from '../scripts/verification-session.mjs';
const session=await verificationSession('workflow-races');
const {base, library, exe, output:out}=session;
const output=join(out,'workflow-native.json');
const fixture=join(base,'linked fixture');
const run = promisify(execFile), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = {status:'RUNNING', executable:exe, build:session.build, sha256:session.sha256, checks:[], errors:[], notes:[
  'Real Windows Tauri UI, native commands, SQLite, backup/restore and normal close.',
  'Controlled IPC gates hold real responses; read errors and folder-picker results are simulated. No arbitrary delays are used to create race orderings.',
  'Only disposable V3 storage and folders under the current verification run are used. No user clipboard or linked folders are changed.'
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
  const { env, endpoint, marker }=await browserSession(session.env);
  child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env});
  for(let i=0;i<200;i++) {if(child.exitCode!==null)throw Error('App exited '+child.exitCode);try{if((await fetch(endpoint+'/json/version')).ok)break;}catch{}await pause(150);}
  browser=await chromium.connectOverCDP(endpoint);page=browser.contexts()[0].pages()[0];
  await verifyPage(page, marker);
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
  assert.ok(normalized(backup.path).startsWith(normalized(library)+'\\'),'Storage must be isolated');
  const suffix=randomUUID().slice(0,8), name='Workflow retry '+suffix;
  await page.getByRole('button',{name:'Add portrait',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'Add portrait',exact:true});
  await dialog.getByLabel('Name',{exact:true}).fill(name);
  await arm('load_catalogue','fail');
  await dialog.getByRole('button',{name:'Save portrait'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Saved successfully');
  assert.equal((await invoke('load_catalogue')).portraits.filter(p=>p.displayName===name).length,1);
  await dialog.getByRole('button',{name:'Retry refresh'}).click();
  await expect(dialog).not.toBeVisible();
  assert.equal((await invoke('load_catalogue')).portraits.filter(p=>p.displayName===name).length,1);
  assert.equal(await page.evaluate(()=>window.__workflowAudit.events.filter(e=>e.command==='save_portrait').length),1);
  await check('Portrait save commits once; failed refresh gives Retry refresh and never creates a duplicate');

  await page.getByRole('button',{name:'Add portrait',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Add portrait',exact:true});
  await dialog.getByLabel('Name',{exact:true}).fill('Before '+suffix);
  await dialog.getByRole('textbox',{name:'Search collections'}).fill('Workflow tag '+suffix);
  await arm('save_tag');
  await dialog.getByRole('button',{name:'+ Create “Workflow tag '+suffix+'”'}).click();await entered();
  await dialog.getByLabel('Name',{exact:true}).fill('After '+suffix);
  await expect(dialog.getByRole('button',{name:'Save portrait'})).toBeDisabled();
  await expect.poll(()=>page.evaluate(()=>typeof window.__workflowAudit.gate.release)).toBe('function');
  await release();
  await expect(dialog.getByRole('button',{name:'Save portrait'})).toBeEnabled();
  await dialog.getByRole('button',{name:'Save portrait'}).click();await expect(dialog).not.toBeVisible();
  const tagged=(await invoke('load_catalogue')).portraits.find(p=>p.displayName==='After '+suffix);
  assert.ok(tagged);assert.equal(tagged.tagIds.length,1);
  await check('Pending tag creation blocks premature Save and preserves newer portrait text and tag membership');

  await arm('load_boards');await nav('Boards').click();await entered();
  await expect.poll(()=>page.evaluate(()=>typeof window.__workflowAudit.gate.release)).toBe('function');
  await page.getByRole('button',{name:'New item',exact:true}).first().click();
  dialog=page.getByRole('dialog',{name:'New item'});
  const boardName='Workflow board '+suffix;
  await dialog.getByLabel('Full name').fill(boardName);await dialog.getByLabel('Display title').fill('Audit board');
  await dialog.getByRole('button',{name:'Save item'}).click();await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('option',{name:boardName,exact:true})).toBeVisible();
  await release();
  await expect(page.getByRole('option',{name:boardName,exact:true})).toBeVisible();
  await check('Old Boards load delivered after a new save cannot hide the newly saved Board');

  const board=(await invoke('load_boards')).find(b=>b.displayName===boardName);assert.ok(board);
  await arm('plugin:dialog|open','picker',fixture);
  await page.getByRole('option',{name:boardName,exact:true}).dblclick();await entered();
  const newer={id:board.id,sectionId:board.sectionId,displayName:'Renamed '+suffix,notes:'Concurrent newer notes',linkedFolderPath:null};
  await invoke('save_board',{input:newer,thumbnailSource:null,displayTitle:'New title'});
  await release();
  await expect(page.getByRole('option',{name:newer.displayName,exact:true})).toBeVisible();
  const linked=(await invoke('load_boards')).find(b=>b.id===board.id);
  assert.equal(linked.displayName,newer.displayName);assert.equal(linked.notes,newer.notes);assert.equal(linked.displayTitle,'New title');assert.equal(linked.linkedFolderPath,fixture);
  await assert.rejects(()=>invoke('link_folder',{kind:'board',id:board.id,previous:null,path:fixture}),/changed/i);
  assert.equal(hash(await readFile(sentinel)),beforeHash);
  await check('Delayed Board relink changes only the link, preserves concurrent metadata, and rejects a stale previous link');

  await nav('Studio').click();
  await page.getByRole('button',{name:'+ New project',exact:true}).click();
  await page.getByLabel('Project name',{exact:true}).fill('Workflow project '+suffix);
  await arm('power_load','fail');
  await page.getByRole('button',{name:'Create project',exact:true}).click();
  await expect(page.getByRole('button',{name:'Create project',exact:true})).not.toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Operation completed');
  assert.equal((await invoke('power_load')).projects.filter(p=>p.name==='Workflow project '+suffix).length,1);
  await check('Studio acknowledges a committed project despite refresh failure and closes the create form');

  await nav('Notes').click();
  await expect(nav('Notes')).toHaveAttribute('aria-current','page');
  await page.getByRole('button',{name:'Take a note…',exact:true}).click();
  await page.getByLabel('Note title',{exact:true}).fill('Leave barrier '+suffix);
  await arm('save_project_note');
  await page.getByRole('button',{name:'Save now',exact:true}).click();await entered();
  await nav('Boards').click();
  await expect(page.locator('.keep-notes-page')).toBeVisible();
  await page.getByLabel('Note text',{exact:true}).fill('Latest text while save is pending');
  await release();
  await expect(page.locator('.boards-page')).toBeVisible();
  assert.equal((await invoke('load_project_notes')).find(n=>n.title==='Leave barrier '+suffix).body,'Latest text while save is pending');
  await nav('Notes').click();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox',{name:'Search commands and portraits'}).fill('Director’s Desk');
  await page.keyboard.press('Enter');
  await expect(nav('Director’s Desk')).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('complementary',{name:'Main navigation'})).toBeVisible();
  await page.getByLabel('New canvas name').fill('Leave canvas '+suffix);
  await arm('director_save');await page.getByRole('button',{name:'Create canvas',exact:true}).click();await entered();
  await nav('Boards').click();await expect(page.locator('.director-desk')).toBeVisible();
  await release();await expect(page.locator('.boards-page')).toBeVisible();
  assert.ok((await invoke('director_load')).some(b=>b.document.name==='Leave canvas '+suffix));
  await nav('Director’s Desk').click();await page.keyboard.press('Escape');
  await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible();
  await check('Notes and Director shell navigation waits for accepted writes, preserves newer text, and supports palette and Escape');

  await nav('Backups & recovery').click();
  const previews=page.getByRole('button',{name:'Preview / Restore',exact:true});
  await expect(previews.first()).toBeVisible();
  await arm('inspect_backup');await previews.first().click();await entered();
  await expect(previews.first()).toBeDisabled();
  await expect(page.getByRole('button',{name:'+ Create backup',exact:true})).toBeDisabled();
  await expect.poll(()=>page.evaluate(()=>typeof window.__workflowAudit.gate.release)).toBe('function');
  await release();
  await expect(page.getByRole('dialog',{name:'Restore preview'})).toBeVisible();
  await page.getByRole('dialog',{name:'Restore preview'}).getByRole('button',{name:'Cancel',exact:true}).click();
  await arm('plugin:dialog|open','picker',null);await page.getByRole('button',{name:'Open backup…',exact:true}).click();await entered();
  await expect(page.getByRole('button',{name:'+ Create backup',exact:true})).toBeDisabled();
  await release();await expect(page.getByRole('button',{name:'+ Create backup',exact:true})).toBeEnabled();
  await check('Backup preview is exclusive; cancelled picker unlocks the page without changing the restore target');

  await page.screenshot({path:join(out,'workflow-backups.png')});
  assert.deepEqual(report.errors,[]);
  await invoke('restore_backup',{path:backup.path,mode:'replace'});backup=null;
  assert.equal(hash(await readFile(sentinel)),beforeHash);
  await close();await check('Disposable catalogue restored, linked sentinel unchanged, and native app closed normally');
  report.status='PASS';await save();
} catch(error) {
  report.status='FAIL';report.failure=String(error.stack??error);console.error(error);
  if(page)try{await page.screenshot({path:join(out,'workflow-failure.png')});}catch{}
  if(page)try{await page.evaluate(()=>window.__workflowAudit?.gate?.release?.());if(backup)await invoke('restore_backup',{path:backup.path,mode:'replace'});}catch(error){report.cleanupFailure=String(error);}
  try{await close();}catch(error){report.closeFailure=String(error);}
  await save();process.exitCode=1;
}
