import {chromium,expect} from '@playwright/test';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');
assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const mode=process.argv[2]??'baseline';const workers=process.argv[3]??'12';
const exe=join(root,mode==='baseline'?'evidence/cpu/organisation-v2-baseline.exe':'evidence/verification/organisation-v2-verification.exe');
const run=promisify(execFile),pause=ms=>new Promise(r=>setTimeout(r,ms));
const report={mode,workers:Number(workers),imageDimensions:[2048,2560],images:48,rounds:[],errors:[]};
const child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,ORGANISATION_V2_CPU_WORKERS:workers,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9560'}});
let browser,page,backup;
try{
 for(let i=0;i<200;i++){try{if((await fetch('http://127.0.0.1:9560/json/version')).ok)break;}catch{}if(child.exitCode!==null)throw Error('Fixture exited');await pause(150);}
 browser=await chromium.connectOverCDP('http://127.0.0.1:9560');page=browser.contexts()[0].pages()[0];await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});
 const invoke=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
 const state=await invoke('load_catalogue');report.initialPortraits=state.portraits.length;backup=await invoke('create_backup');
 assert.ok(backup.path.toLowerCase().includes('test-data\\native-v2'));
 const files=(await readdir(join(root,'test-data/cpu-milestone/images'))).sort().map(x=>join(root,'test-data/cpu-milestone/images',x));
 const cpu=async()=>Number((await run('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${child.pid}).TotalProcessorTime.TotalMilliseconds`],{windowsHide:true})).stdout.trim());
 for(let round=0;round<2;round++){
  const input=files.map((path,i)=>({key:crypto.randomUUID(),input:{id:null,displayName:`Benchmark ${round} ${i}`,sectionId:'blush',linkedFolderPath:null,notes:''},source:{kind:'path',path}}));
  const cpuBefore=await cpu();await page.evaluate(()=>{window.__cpuGaps=[];let last=performance.now();window.__cpuTimer=setInterval(()=>{const now=performance.now();window.__cpuGaps.push(now-last);last=now;},16);});
  const begin=performance.now();let batch;
  if(mode==='baseline')for(const item of input)await invoke('save_portrait',{input:item.input,thumbnailSource:item.source.path});
  else{const jobId=crypto.randomUUID();batch={results:[],workers:0};for(let at=0;at<input.length;at+=24){const result=await invoke('import_portrait_batch',{jobId,items:input.slice(at,at+24)});batch.results.push(...result.results);batch.workers=result.workers;}await invoke('control_image_import',{jobId,action:'finish'});assert.equal(batch.results.filter(r=>r.status==='saved').length,files.length);}
  const importMs=performance.now()-begin;const nativeCpuMs=(await cpu())-cpuBefore;
  const responsiveness=await page.evaluate(()=>{clearInterval(window.__cpuTimer);const a=window.__cpuGaps.sort((a,b)=>a-b);return {timerP95Ms:a[Math.floor(a.length*.95)]??0,maxTimerGapMs:a.at(-1)??0};});
  await invoke('restore_backup',{path:backup.path,mode:'replace'});
  const scans=[];for(let n=0;n<2;n++){const started=performance.now();await invoke('power_scan',{root:join(root,'test-data/cpu-milestone/images'),sectionId:'blush',batchId:null});scans.push(performance.now()-started);}
  report.rounds.push({importMs,nativeCpuMs,averageNativeCores:nativeCpuMs/importMs,responsiveness,imagesPerSecond:files.length*1000/importMs,scanMs:scans,batch});
  await invoke('restore_backup',{path:backup.path,mode:'replace'});console.log(mode,workers,'round',round,report.rounds.at(-1));
 }
 report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);console.error(error);process.exitCode=1;}
finally{
 if(page&&backup)try{await page.evaluate(path=>window.__TAURI_INTERNALS__.invoke('restore_backup',{path,mode:'replace'}),backup.path);}catch(error){report.errors.push(String(error));}
 if(child.exitCode===null){await pause(800);await run('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Ownership mismatch'};(Get-Process -Id ${child.pid}).CloseMainWindow()`],{windowsHide:true});for(let i=0;i<200&&child.exitCode===null;i++)await pause(150);if(child.exitCode!==0){report.status='FAIL';report.closeFailure={exitCode:child.exitCode,toast:await page.locator('.toast').allTextContents().catch(()=>[])};process.exitCode=1;}}
 if(browser)await browser.close();await mkdir(join(root,'evidence/cpu'),{recursive:true});await writeFile(join(root,`evidence/cpu/${mode}-${workers}.json`),JSON.stringify(report,null,2));
}
