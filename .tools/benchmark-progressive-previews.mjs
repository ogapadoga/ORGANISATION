
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFile, mkdir, writeFile, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const [label, exeArg] = process.argv.slice(2);
assert.match(label, /^(before|after)$/);
const exe = resolve(exeArg);
const base = join(root, "test-data", "progressive-previews-2026-11-06");
const runId = String(Date.now());
const master = join(base, "master");
const output = join(root, "evidence", "image-viewer", "progressive-previews");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
await mkdir(master, { recursive: true });
await mkdir(output, { recursive: true });
try {
  await access(join(master, "Photo 48.jpg"));
} catch {
  execFileSync("python", ["-c", [
    "from PIL import Image",
    "from pathlib import Path",
    "import sys",
    "folder=Path(sys.argv[1])",
    "for i in range(48):",
    "    width,height=(6000,4000) if i%8==7 else (3600,2400)",
    "    img=Image.effect_noise((1200,800), 25+i%12).convert('RGB')",
    "    img.resize((width,height),Image.Resampling.BILINEAR).save(folder/f'Photo {i+1:02}.jpg',quality=90)",
  ].join("\n"), master], { windowsHide: true });
}
const count = 48;
const photos = Array.from({length: count}, (_, i) => "Photo " + String(i+1).padStart(2,"0") + ".jpg");
async function fixture(name, list) {
  const folder = join(base, label, runId, name);
  await mkdir(folder, { recursive: true });
  await Promise.all(list.map(photo => copyFile(join(master, photo), join(folder, photo))));
  return folder;
}
const empty = await fixture("ready", []);
const folders = await Promise.all(Array.from({length:5}, (_,i) => fixture("timed-"+i, photos)));
const obsolete = await fixture("obsolete", photos);
const target = await fixture("target", photos.slice(0, 4));
const port = 9588;
const cdp = "http://127.0.0.1:" + port;
const endpoint = () => fetch(cdp+"/json/version").then(r=>r.ok,()=>false);
assert.equal(await endpoint(),false);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(ORGANISATION_|WEBVIEW2_)/i.test(key)));
const child = spawn(exe, ["--image-viewer", empty], {windowsHide:true, stdio:"ignore",env:{
  ...env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:"--remote-debugging-port="+port,
}});
let browser;
const errors = [];
try {
  for(let i=0;i<160 && !(await endpoint());i++) {
    assert.equal(child.exitCode,null);
    await pause(150);
  }
  browser = await chromium.connectOverCDP(cdp);
  const page = browser.contexts()[0].pages()[0];
  page.on("pageerror", error => errors.push(String(error)));
  const address = page.getByLabel("Folder address",{exact:true});
  await address.waitFor({state:"attached"});
  async function browse(folder, expected) {
    return page.evaluate(async ({folder, expected}) => {
      const input = document.querySelector('[aria-label="Folder address"]');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
      set.call(input, folder);
      input.dispatchEvent(new Event("input",{bubbles:true}));
      const form = input.form;
      const start = performance.now();
      form.requestSubmit();
      let first = null;
      return new Promise((done,reject) => {
        function frame(now) {
          const loaded = input.value === folder
            ? [...document.querySelectorAll(".iv-thumb img")].filter(img=>img.complete && img.naturalWidth>0).length : 0;
          if(loaded && first===null) first=now-start;
          if(loaded===expected) done({firstMs: Math.round(first), allMs: Math.round(now-start)});
          else if(now-start>30000) reject(new Error("Timed out with "+loaded+" thumbnails; "+document.querySelector(".image-viewer")?.innerText.slice(0,400)));
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      });
    }, {folder,expected});
  }
  const cold=[];
  for(const folder of folders) {
    const timing=await browse(folder,count);
    cold.push(timing);
    console.log("cold",timing);
  }
  const warm=[];
  for(const folder of folders) {
    const timing=await browse(folder,count);
    warm.push(timing);
    console.log("warm",timing);
  }
  const switchRun = await page.evaluate(async ({obsolete,target}) => {
    const invoke=window.__TAURI_INTERNALS__.invoke;
    const listing=await invoke("viewer_load",{path:obsolete});
    const start=performance.now();
    const old=invoke("viewer_thumbnails",{ids:listing.entries.map(x=>x.id),generation:listing.generation})
      .then(rows=>({obsoleteReturned:rows.filter(row=>row.data).length, obsoleteFinishedMs:Math.round(performance.now()-start)}));
    await new Promise(resolve=>setTimeout(resolve,35));
    const switchAt=performance.now();
    const next=await invoke("viewer_load",{path:target});
    const ready=await invoke("viewer_thumbnails",{ids:next.entries.map(x=>x.id),generation:next.generation});
    const targetReadyMs=Math.round(performance.now()-switchAt);
    return {...await old, targetReadyMs, targetCount:ready.filter(row=>row.data).length};
  }, {obsolete,target});
  console.log("switch",switchRun);
  assert.equal(switchRun.targetCount,4);
  assert.deepEqual(errors,[]);
  await writeFile(join(output,label+".json"),JSON.stringify({label,exe,photos:count,cold,warm,switchRun,errors},null,2));
} finally {
  if(child.exitCode===null) {
    execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
      "$p=Get-CimInstance Win32_Process -Filter 'ProcessId="+child.pid+"'; if ($p.ExecutablePath -ine '"+exe+"' -or $p.ParentProcessId -ne "+process.pid+") {throw 'Unexpected process'}; if (-not (Get-Process -Id "+child.pid+").CloseMainWindow()) {throw 'Close refused'}"],{windowsHide:true});
    for(let i=0;i<100 && child.exitCode===null;i++) await pause(100);
    assert.equal(child.exitCode,0);
  }
  if(browser) await browser.close();
}

