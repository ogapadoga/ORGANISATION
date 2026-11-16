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
  let busy=false;try{busy=(await fetch('http://127.0.0.1:9576/json/version')).ok;}catch{}assert.equal(busy,false);
  child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9576'}});
  for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error('Fixture exited');try{if((await fetch('http://127.0.0.1:9576/json/version')).ok)break;}catch{}await pause(150);}
  browser=await chromium.connectOverCDP('http://127.0.0.1:9576');page=browser.contexts()[0].pages()[0];page.on('pageerror',e=>report.errors.push(String(e)));
  await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});backup=await invoke('create_backup');assert.ok(backup.path.includes('test-data\\native-v2'));
  await page.getByRole('button',{name:'ALL',exact:true}).click();await page.getByRole('button',{name:'Reset view',exact:true}).click();
  const card=page.locator('.portrait').first();await card.click({button:'right'});
  assert.deepEqual(await page.getByRole('menuitem').allTextContents(),['Link Folder','Delete','Tags']);report.checks.push('Portrait right-click contains exactly Link Folder, Delete and Tags');
  await page.screenshot({path:join(root,'evidence/portrait-menu/context-menu.png')});
  await page.getByRole('menuitem',{name:'Tags',exact:true}).click();await expect(page.getByRole('textbox',{name:'Search collections',exact:true})).toBeVisible();await page.getByRole('button',{name:'Close dialog',exact:true}).click();report.checks.push('Tags opens existing tag management');
  await card.click({button:'right'});await page.getByRole('menuitem',{name:'Delete',exact:true}).click();await expect(page.getByRole('dialog',{name:'Type Delete to continue',exact:true})).toBeVisible();await page.getByRole('textbox',{name:'Type Delete',exact:true}).fill('Delete');await page.getByRole('button',{name:'Continue to confirmation',exact:true}).click();await expect(page.getByRole('dialog',{name:'Delete portrait card?',exact:true})).toBeVisible();await page.getByRole('button',{name:'Cancel',exact:true}).click();report.checks.push('Delete retains the intent check, portrait confirmation and Cancel');
  assert.deepEqual(report.errors,[]);report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);process.exitCode=1;console.error(error);}
finally{
  if(page&&backup){await invoke('restore_backup',{path:backup.path,mode:'replace'});await pause(1000);}
  if(child?.exitCode===null){await run('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Wrong owned process'};if(-not(Get-Process -Id ${child.pid}).CloseMainWindow()){throw 'Normal close refused'}`],{windowsHide:true});for(let i=0;i<180&&child.exitCode===null;i++)await pause(150);assert.equal(child.exitCode,0);}
  if(browser)await browser.close();await writeFile(join(root,'evidence/portrait-menu/native-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
