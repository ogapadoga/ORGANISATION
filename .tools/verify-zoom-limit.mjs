import{chromium,expect}from'@playwright/test';
import{spawn,execFile}from'node:child_process';
import{promisify}from'node:util';
import{resolve,join}from'node:path';
import{writeFile}from'node:fs/promises';
import assert from'node:assert/strict';
const root=resolve(import.meta.dirname,'..'),exe=join(root,'evidence/verification/organisation-v2-verification.exe');assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const run=promisify(execFile),pause=ms=>new Promise(r=>setTimeout(r,ms));
const report={status:'RUNNING',checks:[],errors:[]};let child,browser,page,backup;
const invoke=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
try{
  let busy=false;try{busy=(await fetch('http://127.0.0.1:9577/json/version')).ok;}catch{}assert.equal(busy,false);
  child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9577'}});
  for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error('Fixture exited');try{if((await fetch('http://127.0.0.1:9577/json/version')).ok)break;}catch{}await pause(150);}
  browser=await chromium.connectOverCDP('http://127.0.0.1:9577');page=browser.contexts()[0].pages()[0];page.on('pageerror',e=>report.errors.push(String(e)));
  await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});backup=await invoke('create_backup');assert.ok(backup.path.includes('test-data\\native-v2'));

  await page.getByRole('button',{name:'ALL',exact:true}).click();await page.getByRole('button',{name:'Reset view',exact:true}).click();
  const canvas=page.getByRole('main',{name:'Portrait canvas',exact:true});const scale=()=>canvas.getAttribute('data-zoom-scale').then(Number);const floor=44/72;
  const box=await canvas.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.keyboard.down('Control');await page.mouse.wheel(0,100000);await page.keyboard.up('Control');await expect.poll(scale).toBe(floor);report.checks.push('Repeated Ctrl+wheel zoom-out stops at the reference size 44');
  await page.keyboard.down('Control');await page.mouse.wheel(0,-700);await page.keyboard.up('Control');await expect.poll(scale).toBeGreaterThan(floor);report.checks.push('Zoom-in remains available');
  await page.getByRole('button',{name:'Zoom tool',exact:true}).click();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+2,box.y+box.height/2,{steps:12});await page.mouse.up();await expect.poll(scale).toBe(floor);report.checks.push('Dragging the Zoom tool left stops at the same floor');
  await page.getByRole('button',{name:'Reset view',exact:true}).click();assert.ok(await scale()>=floor);report.checks.push('Reset respects the minimum');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.keyboard.down('Control');await page.mouse.wheel(0,100000);await page.keyboard.up('Control');await expect.poll(scale).toBe(floor);
  await page.screenshot({path:join(root,'evidence/zoom-limit/minimum-zoom.png')});
  assert.deepEqual(report.errors,[]);report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);process.exitCode=1;console.error(error);}
finally{
  if(page&&backup){await invoke('restore_backup',{path:backup.path,mode:'replace'});await pause(1000);}
  if(child?.exitCode===null){await run('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Wrong owned process'};if(-not(Get-Process -Id ${child.pid}).CloseMainWindow()){throw 'Normal close refused'}`],{windowsHide:true});for(let i=0;i<180&&child.exitCode===null;i++)await pause(150);assert.equal(child.exitCode,0);}
  if(browser)await browser.close();await writeFile(join(root,'evidence/zoom-limit/native-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
