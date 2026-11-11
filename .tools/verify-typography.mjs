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
const output = join(root, 'evidence/verification/typography-native.json');
const fixture = join(root, 'test-data/typography', randomUUID());
const endpoint = 'http://127.0.0.1:9583';
const run = promisify(execFile), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = {status:'RUNNING', executable:exe, checks:[], errors:[], notes:[
  'Real Windows Tauri UI, native commands, SQLite, backup/restore and normal close.',
  'Controlled IPC gates hold real responses; missing-folder errors are real and no picker or Explorer dispatch is required. No arbitrary delays are used to create race orderings.',
  'Only disposable V2 storage and folders under test-data/typography are used. No user clipboard or linked folders are changed.'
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
  assert.equal(report.build.version,'0.3.30');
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

  await page.evaluate(()=>document.fonts.ready);
  const heading=page.getByRole('heading',{name:'Portrait catalogue.'});
  assert.match(await heading.evaluate(el=>getComputedStyle(el).fontFamily),/League Spartan/);
  assert.equal(await heading.evaluate(el=>getComputedStyle(el).fontWeight),'700');
  assert.match(await nav('Catalogue').evaluate(el=>getComputedStyle(el).fontFamily),/Manrope/);
  const cdp=await page.context().newCDPSession(page);await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const doc=await cdp.send('DOM.getDocument');
  const node=await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'.editorial-gallery h1'});
  const fonts=await cdp.send('CSS.getPlatformFontsForNode',{nodeId:node.nodeId});
  assert.ok(fonts.fonts.some(f=>f.isCustomFont && /Spartan/.test(f.familyName)),JSON.stringify(fonts));
  report.renderedHeadingFonts=fonts.fonts;
  const bodyNode=await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'.v2-heading p'});
  const bodyFonts=await cdp.send('CSS.getPlatformFontsForNode',{nodeId:bodyNode.nodeId});
  assert.ok(bodyFonts.fonts.some(f=>f.isCustomFont && /Manrope/.test(f.familyName)),JSON.stringify(bodyFonts));
  report.renderedBodyFonts=bodyFonts.fonts;

  await page.screenshot({path:join(root,'evidence/verification/typography-catalogue.png')});
  await check('Catalogue uses bundled League Spartan at 700 and Manrope UI text');
  await nav('Appearance').click();
  await expect(page.getByRole('combobox',{name:'Headings',exact:true})).toHaveValue('spartan');
  await expect(page.getByRole('combobox',{name:'Body text',exact:true})).toHaveValue('manrope');
  await page.getByRole('combobox',{name:'Headings',exact:true}).selectOption('georgia');
  await page.getByRole('combobox',{name:'Headings',exact:true}).selectOption('spartan');
  await page.getByRole('combobox',{name:'Body text',exact:true}).selectOption('inter');
  await page.getByRole('combobox',{name:'Body text',exact:true}).selectOption('manrope');
  await expect.poll(async()=>(await invoke('load_catalogue')).settings.appearance_body_font).toBe('manrope');
  const saved=(await invoke('load_catalogue')).settings;
  assert.equal(saved.appearance_heading_font,'spartan');assert.equal(saved.appearance_font_pairing,'custom');
  await check('Font selections persist through real native settings validation');
  await page.screenshot({path:join(root,'evidence/verification/typography-native.png')});
  assert.deepEqual(report.errors,[]);
  await invoke('restore_backup',{path:backup.path,mode:'replace'});backup=null;
  assert.equal(hash(await readFile(sentinel)),beforeHash);
  await close();await check('Disposable catalogue restored, linked sentinel unchanged, and native app closed normally');
  report.status='PASS';await save();
} catch(error) {
  report.status='FAIL';report.failure=String(error.stack??error);console.error(error);
  if(page)try{await page.screenshot({path:join(root,'evidence/verification/typography-native-failure.png')});}catch{}
  if(page)try{await page.evaluate(()=>window.__workflowAudit?.gate?.release?.());if(backup)await invoke('restore_backup',{path:backup.path,mode:'replace'});}catch(error){report.cleanupFailure=String(error);}
  try{await close();}catch(error){report.closeFailure=String(error);}
  await save();process.exitCode=1;
}
