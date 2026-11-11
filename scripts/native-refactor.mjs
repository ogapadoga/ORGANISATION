import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
const run = promisify(execFile);
const base = resolve("test-data/architecture-refactor-native-20261102");
const profile = join(base, "browser-profile");
const runRoot = join(base, `attempt-${Date.now()}`);
const exe = resolve("src-tauri/target/debug/organisation-refactored.exe");
const reportPath = resolve("evidence/architecture-refactor-20261102/native.json");
const endpoint = "http://127.0.0.1:9499";
const hash = b => createHash("sha256").update(b).digest("hex");
const report = { status: "PENDING", executable: exe, nativeRoots: [], browserProfile: profile, checks: [], errors: [], closedPids: [], dialog: "Only plugin:dialog|save response is mocked; identity, health, JSON construction, create-new file writing and fsync execute through real native IPC." };
let child, browser, page;
const pause = ms => new Promise(done => setTimeout(done,ms));
async function persist() { await writeFile(reportPath, JSON.stringify(report,null,2)); }
async function start(root) {
  assert.ok(root.startsWith(base + "\\"));
  await mkdir(root,{recursive:true}); await mkdir(profile,{recursive:true});
  // These fixture locations are declared and confirmed before any launch.
  report.nativeRoots.push(root); await persist();
  const env = {...process.env};
  for (const key of Object.keys(env)) if (key.startsWith("ORGANISATION_")) delete env[key];
  child = spawn(exe,[],{windowsHide:true,stdio:"ignore",env:{...env,ORGANISATION_DATA_DIR:root,WEBVIEW2_USER_DATA_FOLDER:profile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:"--remote-debugging-port=9499 --host-resolver-rules=MAP * ~NOTFOUND"}});
  for(let i=0;i<240;i++) {
    if(child.exitCode!==null) throw Error(`Native startup exited ${child.exitCode}`);
    let ready=false;
    try { ready=(await fetch(endpoint+"/json/version")).ok; } catch(e) { if(!(e instanceof TypeError)) throw e; }
    if(ready) break;
    await pause(150);
  }
  const {stdout:identityText}=await run("powershell.exe",["-NoProfile","-Command",`Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}' | Select-Object ExecutablePath,ParentProcessId,@{n='CreatedUtc';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json`],{windowsHide:true});
  const owned=JSON.parse(identityText); assert.equal(owned.ExecutablePath.toLowerCase(),exe.toLowerCase()); assert.equal(owned.ParentProcessId,process.pid); child.createdUtc=owned.CreatedUtc;
  browser=await chromium.connectOverCDP(endpoint); page=browser.contexts()[0].pages()[0];
  page.on("pageerror", e=>report.errors.push(String(e)));
  await expect(page.locator("body")).not.toBeEmpty();
  const {stdout}=await run("powershell.exe",["-NoProfile","-NonInteractive","-Command","Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object { $_.CommandLine -like '*architecture-refactor-native-20261102*' } | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Depth 3"],{windowsHide:true});
  const processes=JSON.parse(stdout); const list=Array.isArray(processes)?processes:[processes];
  assert.ok(list.some(p=>p.CommandLine.toLowerCase().includes('--user-data-dir="'+profile.toLowerCase()+'"')||p.CommandLine.toLowerCase().includes('--user-data-dir='+profile.toLowerCase())));
  report.actualBrowserProcesses=list;
  let health;
  try { await invoke("load_catalogue"); health={ready:true}; }
  catch(error) { assert.match(String(error),/Recovery required/); health={ready:false}; }
  report.checks.push({scenario:"storage isolation",root,actualBrowserProfileVerified:true});
  await installDialogHook();
  return health;
}
const invoke=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
async function closeOwned() {
  if(!child || child.exitCode!==null) return;
  const pid=child.pid;
  const expectedExe=exe.replaceAll("'","''");
  await run("powershell.exe",["-NoProfile","-NonInteractive","-Command",`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if ($p.ExecutablePath -ine '${expectedExe}' -or $p.ParentProcessId -ne ${process.pid} -or $p.CreationDate.ToUniversalTime().ToString('o') -ne '${child.createdUtc}') { throw 'Owned identity mismatch' }; if (-not (Get-Process -Id ${pid}).CloseMainWindow()) { throw 'Normal close failed' }`],{windowsHide:true});
  for(let i=0;i<200 && child.exitCode===null;i++) await pause(100);
  assert.equal(child.exitCode,0,"Owned fixture closes normally"); report.closedPids.push(pid);
  await browser.close(); browser=undefined; child=undefined; await pause(600); await persist();
}
async function installDialogHook() {
  await page.evaluate(()=>{
    const original=window.fetch.bind(window);
    window.__diagnosticSavePath=null;
    window.__dialogMockCalls=0;
    window.fetch=(input,options)=>{
      const url=typeof input==="string"?input:input.url??String(input);
      if(decodeURIComponent(url).includes("plugin:dialog|save")) {
        window.__dialogMockCalls++;
        return Promise.resolve(new Response(JSON.stringify(window.__diagnosticSavePath),{headers:{"Tauri-Response":"ok","Content-Type":"application/json"}}));
      }
      return original(input,options);
    };
  });
}
async function selectSave(path) { await page.evaluate(path=>{window.__diagnosticSavePath=path;},path); await page.getByRole("button",{name:"Save diagnostics",exact:true}).click(); }
function validate(json,identity) {
  assert.deepEqual(Object.keys(json).sort(),["reportVersion","build","health","counters","events","eventLogAvailable"].sort());
  assert.equal(json.reportVersion,1); assert.deepEqual(json.build,identity);
  assert.deepEqual(Object.keys(json.health).sort(),["ready","schema","sqliteSynchronous","code"].sort());
  assert.deepEqual(Object.keys(json.counters).sort(),["acceptedEvents","droppedEvents","rejectedEvents","retainedEvents"].sort());
  const codes=new Set(["startup.ready","startup.recovery-required","diagnostics.requested","diagnostics.saved","diagnostics.failed"]);
  assert.ok(json.events.length<=64); for(const event of json.events) {assert.deepEqual(Object.keys(event).sort(),["code","sequence"]); assert.ok(codes.has(event.code)); assert.ok(Number.isSafeInteger(event.sequence));}
  const text=JSON.stringify(json); assert.ok(Buffer.byteLength(text)<32768);
  for(const secret of ["PRIVATE_FIXTURE",base,"originals", "displayName", "description", "libraryKey","problem","notices"]) assert.ok(!text.includes(secret),`No private field ${secret}`);
}
try {
  await assert.rejects(access(resolve("test-data/stress-48h/controller.lock")), "Refuse concurrent campaign driving");
  let endpointInUse=false;
  try { await fetch(endpoint+"/json/version"); endpointInUse=true; } catch(e) { if (!(e instanceof TypeError)) throw e; }
  assert.equal(endpointInUse,false,"Fixture port must be unused");
  await mkdir(base,{recursive:true});
  const root=join(runRoot,"catalogue");
  const health=await start(root); assert.equal(health.ready,true);
  await expect(page.locator(".section-scroll").first()).toBeVisible();
  const identity=await invoke("build_identity"); report.runtimeIdentity=identity; report.executableSha256=hash(await readFile(exe));
  const cli=await run(exe,["--build-identity"],{windowsHide:true}); assert.deepEqual(JSON.parse(cli.stdout),identity);
  const initial=await invoke("load_catalogue"); assert.equal(initial.portraits.length,0); assert.equal(initial.sections.length,3);
  const id=await invoke("save_portrait",{input:{id:null,sectionId:initial.sections[0].id,displayName:"PRIVATE_FIXTURE name",linkedFolderPath:join(runRoot,"PRIVATE_FIXTURE-missing-folder"),notes:"PRIVATE_FIXTURE notes"},thumbnailSource:null});
  let saved=await invoke("load_catalogue"); const portrait=saved.portraits.find(p=>p.id===id);
  saved=await invoke("load_catalogue"); report.generatedRecord={id,preservedPrivateFixture:true};
  await page.reload(); await expect(page.getByRole("option")).toHaveCount(1);
  await expect.poll(async()=> (await invoke("load_catalogue")).portraits[0].lastFolderStatus).toBe("missing");
  saved=await invoke("load_catalogue");
  // Exercise actual settings/navigation, native archive roundtrip and restart.
  await page.getByRole("button",{name:"Customise",exact:true}).click();
  await page.getByRole("slider",{name:"Corner radius",exact:true}).fill("11");
  await page.getByRole("button",{name:"Portraits",exact:true}).click();
  await expect(page.locator(".section-scroll").first()).toBeVisible();
  assert.equal((await invoke("load_catalogue")).settings.thumbnail_corner_radius,11);
  await page.getByRole("button",{name:"Backup",exact:true}).click();
  await page.getByRole("button",{name:"+ Create backup",exact:true}).click();
  await expect(page.getByRole("button",{name:"+ Create backup",exact:true})).toBeEnabled();
  const items=await invoke("list_backups"); assert.equal(items.length,1);
  const backup=await invoke("verify_managed_backup",{id:items[0].id}); assert.equal(backup.integrity,"verified");
  const exported=join(runRoot,"roundtrip.organisation-backup");
  await invoke("export_backup",{id:backup.id,destination:exported});
  assert.equal((await invoke("inspect_backup",{path:exported})).portraitCount,1);
  const merge=await invoke("restore_backup",{path:exported,mode:"merge"});
  assert.equal(merge.portraitsAdded,0); assert.equal(merge.portraitsSkipped,1);
  await invoke("save_portrait",{input:{id,sectionId:initial.sections[0].id,displayName:"Changed after backup",linkedFolderPath:join(runRoot,"PRIVATE_FIXTURE-missing-folder"),notes:"Changed"},thumbnailSource:null});
  await invoke("restore_backup",{path:exported,mode:"replace"});
  saved=await invoke("load_catalogue"); assert.equal(saved.portraits[0].displayName,"PRIVATE_FIXTURE name");
  assert.equal(saved.settings.thumbnail_corner_radius,11);
  await page.reload(); await expect(page.locator(".section-scroll").first()).toBeVisible();
  await expect.poll(async()=> (await invoke("load_catalogue")).portraits[0].lastFolderStatus).toBe("missing");
  saved=await invoke("load_catalogue");
  await page.getByRole("button",{name:initial.sections[0].name,exact:true}).click();
  await expect(page.getByRole("main")).toHaveClass(/focus/);
  await page.getByRole("button",{name:"ALL",exact:true}).click();
  await expect(page.getByRole("main")).not.toHaveClass(/focus/);
  await page.getByRole("textbox",{name:"Search portraits",exact:true}).fill("PRIVATE_FIXTURE");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("textbox",{name:"Search portraits",exact:true}).fill("");
  await page.screenshot({path:resolve("evidence/architecture-refactor-20261102/gallery.png")});
  report.checks.push({scenario:"refactored workflows",realSettingsPersistence:true,navigation:true,uiManualBackup:true,realArchiveExportInspect:true,mergeIdempotent:true,replaceRestoresRecordsAndSettings:true,focusAllSearch:true});
  // Reinstall dialog-only hook after navigation.
  await installDialogHook();
  await page.getByRole("button",{name:"Settings",exact:true}).click();
  await page.getByText("Build and diagnostics",{exact:true}).click();
  await expect(page.getByText(identity.buildId,{exact:true})).toBeVisible();
  await selectSave(null); await expect(page.locator(".build-diagnostics [role=status]")).toContainText("cancelled");
  const path=join(runRoot,"PRIVATE_FIXTURE-diagnostics.json"); await selectSave(path);
  await expect(page.locator(".build-diagnostics [role=status]")).toContainText("Diagnostics saved.");
  const bytes=await readFile(path); const json=JSON.parse(bytes); validate(json,identity); assert.equal(json.health.ready,true); assert.equal(json.health.schema,7);
  await selectSave(path); await expect(page.locator(".build-diagnostics [role=status]")).toContainText("not saved"); assert.deepEqual(await readFile(path),bytes);
  await selectSave(join(base,"absent-folder","PRIVATE_FIXTURE.json")); await expect(page.locator(".build-diagnostics [role=status]")).toContainText("not saved");
  const retry=join(runRoot,"retry.json"); await selectSave(retry); await expect(page.locator(".build-diagnostics [role=status]")).toContainText("Diagnostics saved."); validate(JSON.parse(await readFile(retry)),identity);
  assert.deepEqual((await invoke("load_catalogue")).portraits,saved.portraits);
  await page.screenshot({path:resolve("evidence/architecture-refactor-20261102/settings.png")});
  report.checks.push({scenario:"normal catalogue and diagnostics",nativeSaveAndTextEdits:true,identityVisible:true,saveDialogResponseMocked:true,cancel:true,createNew:true,existingFileUnchanged:true,exportFailureAndRetry:true,privateFixtureExcluded:true,reportBytes:bytes.length,reportPath:path});
  await closeOwned(); await start(root); await expect(page.locator(".section-scroll").first()).toBeVisible(); assert.deepEqual((await invoke("load_catalogue")).portraits,saved.portraits); await closeOwned();
  const broken=join(runRoot,"recovery-catalogue"); await mkdir(join(broken,"thumbnails"),{recursive:true});
  const retained=join(broken,"thumbnails","PRIVATE_FIXTURE-retained.png"); const original=Buffer.from("PRIVATE_FIXTURE retained work"); await writeFile(retained,original);
  const badHealth=await start(broken); assert.equal(badHealth.ready,false);
  await expect(page.locator(".loading")).toContainText("Recovery required"); await expect(page.locator(".section-scroll").first()).toHaveCount(0);
  await page.getByText("Build and diagnostics",{exact:true}).click();
  await expect(page.getByText(identity.buildId,{exact:true})).toBeVisible();
  const recoveryPath=join(runRoot,"recovery-diagnostics.json"); await selectSave(recoveryPath); await expect(page.locator(".build-diagnostics [role=status]")).toContainText("Diagnostics saved.");
  const recoveryJson=JSON.parse(await readFile(recoveryPath)); validate(recoveryJson,identity); assert.equal(recoveryJson.health.ready,false); assert.equal(recoveryJson.health.schema,null); assert.equal(recoveryJson.health.code,"catalogue.recovery-required");
  await page.screenshot({path:resolve("evidence/architecture-refactor-20261102/recovery.png")});
  await closeOwned(); assert.deepEqual(await readFile(retained),original);
  await assert.rejects(access(join(broken,"catalogue.sqlite3")));
  report.checks.push({scenario:"recovery interface",editingBlocked:true,diagnosticsUsable:true,retainedBytesUnchanged:true,noCatalogueInitialized:true});
  assert.deepEqual(report.errors,[]); report.status="PASS"; report.fixtureProcessesClosed=true;
} catch(error) { report.status="FAIL"; report.failure=String(error.stack??error); throw error; }
finally { try { await closeOwned(); } finally { await persist(); } }
console.log(JSON.stringify({status:report.status,checks:report.checks.length,report:reportPath}));

