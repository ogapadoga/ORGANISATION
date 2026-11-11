import{chromium,expect}from'@playwright/test';
import{spawn,execFile}from'node:child_process';
import{promisify}from'node:util';
import{readFile,readdir,writeFile}from'node:fs/promises';
import{resolve,join}from'node:path';
import{createHash,randomUUID}from'node:crypto';
import assert from'node:assert/strict';
const root=resolve(import.meta.dirname,'..');assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const exe=join(root,'evidence/verification/organisation-v2-verification.exe');const run=promisify(execFile),pause=ms=>new Promise(r=>setTimeout(r,ms));
const report={status:'RUNNING',checks:[],errors:[]};let child,browser,page,backup;
async function start(){child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9561'}});for(let i=0;i<200;i++){try{if((await fetch('http://127.0.0.1:9561/json/version')).ok)break;}catch{}if(child.exitCode!==null)throw Error('Fixture exited');await pause(150);}browser=await chromium.connectOverCDP('http://127.0.0.1:9561');page=browser.contexts()[0].pages()[0];page.on('pageerror',e=>report.errors.push(String(e)));await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});}
const invoke=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
async function close(){await run('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Wrong owned process'};if(-not (Get-Process -Id ${child.pid}).CloseMainWindow()){throw 'Normal close refused'}`],{windowsHide:true});for(let i=0;i<180&&child.exitCode===null;i++)await pause(150);assert.equal(child.exitCode,0);await browser.close();browser=undefined;child=undefined;await pause(500);}
async function picker(files){await page.evaluate(files=>{window.__cpuFiles=files;if(window.__cpuPickerInstalled)return;window.__cpuPickerInstalled=true;const original=window.fetch.bind(window);window.fetch=(input,options)=>{const url=typeof input==='string'?input:input.url??String(input);if(decodeURIComponent(url).includes('plugin:dialog|open'))return Promise.resolve(new Response(JSON.stringify(window.__cpuFiles),{headers:{'Tauri-Response':'ok','Content-Type':'application/json'}}));return original(input,options);};},files);}
try{
 await start();const initial=await invoke('load_catalogue');backup=await invoke('create_backup');assert.ok(backup.path.includes('test-data\\native-v2'));
 const paths=(await readdir(join(root,'test-data/cpu-milestone/images'))).sort().slice(0,24).map(n=>join(root,'test-data/cpu-milestone/images',n));
 const hashes=await Promise.all(paths.map(async path=>createHash('sha256').update(await readFile(path)).digest('hex')));
 await picker(paths);await page.getByRole('button',{name:'Import images',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Import portraits'});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Import 24 portraits'}).click();await dialog.getByRole('button',{name:'Pause',exact:true}).click();await expect(dialog.getByRole('button',{name:'Resume',exact:true})).toBeVisible();await pause(300);
 await page.screenshot({path:join(root,'evidence/cpu/import-paused.png')});await dialog.getByRole('button',{name:'Resume',exact:true}).click();await dialog.getByRole('button',{name:'Stop import',exact:true}).click();await expect(dialog.getByText(/Import stopped/)).toBeVisible({timeout:20000});
 const afterStop=await invoke('load_catalogue');report.stoppedSaved=afterStop.portraits.length-initial.portraits.length;assert.ok(report.stoppedSaved>=0&&report.stoppedSaved<=24);
 const remaining=dialog.getByRole('button',{name:/^Import \d+ portraits?$/});await remaining.click();await expect(dialog).not.toBeVisible({timeout:20000});const after=await invoke('load_catalogue');assert.equal(after.portraits.length,initial.portraits.length+24);
 const originalIds=new Set(initial.portraits.map(p=>p.id));assert.deepEqual(after.portraits.filter(p=>!originalIds.has(p.id)).map(p=>p.displayName),paths.map(p=>p.split('\\').at(-1).replace('.jpg','')));
 report.checks.push('Actual import dialog: native batch, progress, Pause/Resume, Stop, remaining-only retry and source order');
 const jobId=randomUUID();const items=paths.slice(0,2).map((path,i)=>({key:randomUUID(),input:{id:null,displayName:'Idempotency '+i,sectionId:'powder',linkedFolderPath:null,notes:''},source:{kind:'path',path}}));
 const first=await invoke('import_portrait_batch',{jobId,items});report.workers=first.workers;await invoke('import_portrait_batch',{jobId,items});await invoke('control_image_import',{jobId,action:'finish'});assert.equal((await invoke('load_catalogue')).portraits.length,initial.portraits.length+26);report.checks.push('Retrying an already acknowledged native batch does not create duplicate cards');
 await invoke('restore_backup',{path:backup.path,mode:'replace'});
 await picker(paths);await page.getByRole('button',{name:'Import images',exact:true}).click();await dialog.getByRole('button',{name:'Import 24 portraits'}).click();await dialog.getByRole('button',{name:'Pause',exact:true}).click();await expect(dialog.getByRole('button',{name:'Resume',exact:true})).toBeVisible();await close();report.checks.push('Closing while paused cancels/drains accepted work and exits normally');
 await start();await invoke('restore_backup',{path:backup.path,mode:'replace'});assert.equal((await invoke('load_catalogue')).portraits.length,initial.portraits.length);await close();
 assert.deepEqual(await Promise.all(paths.map(async path=>createHash('sha256').update(await readFile(path)).digest('hex'))),hashes);report.checks.push('Fixture image bytes unchanged; backup restore and process restart preserve the original fixture catalogue');assert.deepEqual(report.errors,[]);report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);console.error(error);process.exitCode=1;if(page)try{await page.screenshot({path:join(root,'evidence/cpu/failure.png')});}catch{}if(child)try{await close();}catch(error){report.closeFailure=String(error);}}
await writeFile(join(root,'evidence/cpu/native-regressions.json'),JSON.stringify(report,null,2));console.log(report);
