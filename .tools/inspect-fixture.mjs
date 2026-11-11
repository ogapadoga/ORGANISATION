import { chromium } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const browser=await chromium.connectOverCDP('http://127.0.0.1:9557');
const page=browser.contexts()[0].pages()[0];
console.log(await page.evaluate(()=>({toast:document.querySelector('.toast')?.textContent,body:document.body.innerText.slice(-500),internals:Object.keys(window.__TAURI_INTERNALS__)})));
await page.evaluate(()=>{window.__v2calls=[];const old=window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);window.__TAURI_INTERNALS__.invoke=(cmd,args,...rest)=>{window.__v2calls.push({cmd,args});return old(cmd,args,...rest).then(value=>{window.__v2calls.push({ok:cmd});return value;},error=>{window.__v2calls.push({failed:cmd,error:String(error)});throw error;});};});
console.log((await promisify(execFile)('powershell.exe',['-NoProfile','-Command',"$p=Get-CimInstance Win32_Process -Filter \"Name='organisation-v2-verification.exe'\"; if ($p.ExecutablePath -ine 'C:\\Codex\\ORGANISATION-V2\\evidence\\verification\\organisation-v2-verification.exe') { throw 'Wrong process' }; Get-Process -Id $p.ProcessId | Format-List Id,MainWindowTitle,MainWindowHandle,Responding; (Get-Process -Id $p.ProcessId).CloseMainWindow()"],{windowsHide:true})).stdout);
await new Promise(done=>setTimeout(done,3000));
try{console.log(await page.evaluate(()=>({calls:window.__v2calls,toast:document.querySelector('.toast')?.textContent})));}catch(error){console.log(String(error));}
await browser.close();
