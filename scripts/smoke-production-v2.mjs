import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, writeFile, access, realpath } from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve, join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
const workspace=resolve(import.meta.dirname,'..');
assert.equal(workspace.toLowerCase(),'c:\\codex\\organisation-v2');
const manifest=JSON.parse(await readFile(join(workspace,'package.json'),'utf8'));
const exe=join(workspace,`ORGANISATION V2 ${manifest.version}.exe`);
const library=join(process.env.LOCALAPPDATA,'com.local.organisation.v2');
const endpoint='http://127.0.0.1:9558';
const run=promisify(execFile);
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const hash=data=>createHash('sha256').update(data).digest('hex');
const normalized=value=>value.replace(/^\\\\\?\\/,'').replaceAll('/','\\').toLowerCase();
const report={status:'RUNNING',executable:exe,productionLibrary:library,checks:[],errors:[]};
let child,browser,page;
try{
 let exists=true;try{await access(library);}catch(e){if(e.code==='ENOENT')exists=false;else throw e;}
 if(exists){const prior=JSON.parse(await readFile(join(workspace,'evidence/production-smoke-first-attempt.json'),'utf8'));assert.equal(prior.libraryExistedBefore,false);assert.equal(prior.productionLibrary,library);assert.equal(prior.executable,exe);assert.equal(prior.status,'FAIL');report.resumedOwnFirstLaunch=true;}report.libraryExistedBefore=exists;
 let busy=false;try{busy=(await fetch(endpoint+'/json/version')).ok;}catch(e){if(!(e instanceof TypeError))throw e;}assert.equal(busy,false);
 report.identity=JSON.parse((await run(exe,['--build-identity'],{windowsHide:true})).stdout);assert.equal(report.identity.application,'ORGANISATION V2');assert.equal(report.identity.version,manifest.version);assert.equal(report.identity.debugAssertions,false);
 const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('ORGANISATION_')||key.startsWith('WEBVIEW2_'))delete env[key];
 child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9558 --host-resolver-rules=MAP * ~NOTFOUND'}});report.pid=child.pid;
 for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error('Production startup exited '+child.exitCode);try{if((await fetch(endpoint+'/json/version')).ok)break;}catch(e){if(!(e instanceof TypeError))throw e;}await pause(150);}
 browser=await chromium.connectOverCDP(endpoint);page=browser.contexts()[0].pages()[0];page.on('pageerror',e=>report.errors.push(String(e)));
 await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});
 const data=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('load_catalogue'));
 assert.equal(data.portraits.length,100);assert.equal(data.tags.tags.length,0);
 const actualLibrary=dirname(await realpath(join(library,'catalogue.sqlite3')));report.resolvedLibrary=actualLibrary;
 assert.equal(actualLibrary.split(/[\\/]/).at(-1),'com.local.organisation.v2');
 assert.ok(data.portraits.every(p=>normalized(p.thumbnailPath).startsWith(normalized(actualLibrary)+'\\thumbnails\\')));
 assert.equal((await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('load_project_notes'))).length,0);
 report.checks.push('Actual delivered release initializes only bundled examples in its ordinary V2 storage; no verification records copied.');
 const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object { $_.CommandLine -like '*com.local.organisation.v2*' -and $_.CommandLine -notlike '*test-data*' } | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Depth 3"],{windowsHide:true});
 const raw=JSON.parse(stdout);const list=Array.isArray(raw)?raw:[raw];assert.ok(list.some(p=>p.CommandLine.toLowerCase().includes('com.local.organisation.v2')));report.browserProcesses=list;report.checks.push('Actual production WebView profile uses V2 identity.');
 await page.setViewportSize({width:1520,height:940});await page.getByRole('button',{name:'Reset view',exact:true}).click();await page.getByRole('button',{name:'Navigator',exact:true}).click();await pause(300);await page.screenshot({path:join(workspace,'evidence/production-preview.png')});
 const pid=child.pid;await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if ($p.ExecutablePath -ine '${exe.replaceAll("'","''")}' -or $p.ParentProcessId -ne ${process.pid}) {throw 'Owned production process mismatch'}; if (-not (Get-Process -Id ${pid}).CloseMainWindow()) {throw 'Normal close refused'}`],{windowsHide:true});
 for(let i=0;i<120&&child.exitCode===null;i++)await pause(150);assert.equal(child.exitCode,0);await browser.close();browser=undefined;
 report.checks.push('Normal close succeeded for the actual production executable.');assert.deepEqual(report.errors,[]);report.sha256=hash(await readFile(exe));report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);console.error(error);process.exitCode=1;if(browser)await browser.close();}
await writeFile(join(workspace,'evidence/production-smoke.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks);
