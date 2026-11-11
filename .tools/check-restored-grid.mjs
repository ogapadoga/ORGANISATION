import{chromium,expect}from'@playwright/test';
import{spawn,execFile}from'node:child_process';
import{promisify}from'node:util';
import{resolve,join}from'node:path';
import{writeFile}from'node:fs/promises';
import assert from'node:assert/strict';
const root=resolve(import.meta.dirname,'..');assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const exe=join(root,'evidence/verification/organisation-v2-verification.exe');
const pause=ms=>new Promise(r=>setTimeout(r,ms)),run=promisify(execFile);
const report={status:'RUNNING',themes:[],errors:[],source:'V1 src/styles/editorial-gallery.css and dark-theme.css; V2 dot override removed'};
let child,browser,page,backup;
const invoke=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
try{
  let busy=false;try{busy=(await fetch('http://127.0.0.1:9562/json/version')).ok;}catch{}assert.equal(busy,false);
  child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9562'}});
  for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error('Fixture exited');try{if((await fetch('http://127.0.0.1:9562/json/version')).ok)break;}catch{}await pause(150);}
  browser=await chromium.connectOverCDP('http://127.0.0.1:9562');page=browser.contexts()[0].pages()[0];page.on('pageerror',e=>report.errors.push(String(e)));
  await expect(page.getByRole('heading',{name:'Portrait catalogue.'})).toBeVisible({timeout:20000});backup=await invoke('create_backup');assert.ok(backup.path.toLowerCase().includes('test-data\\native-v2'));
  await page.setViewportSize({width:1520,height:940});await page.getByRole('button',{name:'ALL',exact:true}).click();await page.getByRole('button',{name:'Reset view',exact:true}).click();
  const navigator=page.getByRole('button',{name:'Navigator',exact:true});if(await navigator.getAttribute('aria-pressed')==='true')await navigator.click();
  const toggle=page.getByRole('switch',{name:'Dark mode',exact:true});if(await toggle.getAttribute('aria-checked')==='true')await toggle.click();
  for(const theme of ['light','dark']){
    if(theme==='dark')await toggle.click();await pause(300);
    const style=await page.locator('.catalogue').evaluate(el=>{const s=getComputedStyle(el);return{image:s.backgroundImage,size:s.backgroundSize,position:s.backgroundPosition,colour:s.backgroundColor};});
    assert.ok(style.size.split(',').every(size=>size.trim()==='48px 48px'));assert.ok(style.image.includes('linear-gradient'));assert.equal(style.image.includes('radial-gradient'),false);
    const screenshot=join(root,`evidence/grid-restoration/${theme}.png`);await page.screenshot({path:screenshot});report.themes.push({theme,style,screenshot});
  }
  assert.deepEqual(report.errors,[]);report.status='PASS';
}catch(error){report.status='FAIL';report.failure=String(error.stack??error);process.exitCode=1;console.error(error);}
finally{
  if(page&&backup){await pause(500);await invoke('restore_backup',{path:backup.path,mode:'replace'});}
  if(child&&child.exitCode===null){await pause(300);await run('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}';if($p.ExecutablePath -ine '${exe}' -or $p.ParentProcessId -ne ${process.pid}){throw 'Wrong owned process'};if(-not(Get-Process -Id ${child.pid}).CloseMainWindow()){throw 'Normal close refused'}`],{windowsHide:true});for(let i=0;i<180&&child.exitCode===null;i++)await pause(150);assert.equal(child.exitCode,0);}
  if(browser)await browser.close();await writeFile(join(root,'evidence/grid-restoration/verification.json'),JSON.stringify(report,null,2));console.log(report);
}
