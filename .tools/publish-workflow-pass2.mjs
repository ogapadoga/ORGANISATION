import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');process.chdir(root);
const json=async path=>JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const {version}=await json('package.json');assert.equal(version,'0.3.29');
const reports=await Promise.all(['evidence/verification/pass2-native.json','evidence/verification/native-results.json','evidence/image-viewer/native-verification.json','evidence/viewer-delete/native-verification.json'].map(json));
for(const report of reports){assert.equal(report.status,'PASS');assert.deepEqual(report.errors,[]);}
const checks=await readFile('evidence/verification/pass2-project-check.log','utf8');
assert.match(checks,/Test Files\s+68 passed/);assert.match(checks,/Tests\s+331 passed/);assert.match(checks,/built in/);
assert.match(await readFile('evidence/verification/pass2-rust-all.log','utf8'),/test result: ok\. 149 passed; 0 failed/);
const focused=await json('evidence/verification/pass2-after-tests.json');assert.equal(focused.numFailedTests,0);assert.equal(focused.numPassedTests,23);
const identity=file=>JSON.parse(execFileSync(file,['--build-identity'],{windowsHide:true,encoding:'utf8'}));
const exe=resolve('src-tauri/target/release/organisation-v2.exe'), build=identity(exe);
assert.equal(build.version,version);assert.equal(build.edition,'desktop');assert.equal(build.profile,'release');assert.equal(build.stressTest,false);assert.equal(build.developmentTools,false);
let productionManifest;
for(const item of await readdir('src-tauri/target/release/build',{withFileTypes:true})){
  if(!item.isDirectory()||!item.name.startsWith('organisation-v2-'))continue;
  try{const bytes=await readFile(join('src-tauri/target/release/build',item.name,'out/build-inputs.sha256'));if(hash(bytes)===build.sourceFingerprint)productionManifest=bytes;}
  catch(e){if(e.code!=='ENOENT')throw e;}
}
assert.ok(productionManifest,'Production build-input manifest must exist');
const nativeManifest=await readFile('evidence/verification/pass2-native-inputs.sha256');
assert.equal(hash(nativeManifest),reports[0].build.sourceFingerprint);
for(const [kind,bytes] of [['production',productionManifest],['native',nativeManifest]]){
  for(const line of bytes.toString('utf8').trimEnd().split('\n')){
    const [file,expected]=line.split('\t');assert.equal(hash(await readFile(file)),expected,`${kind} input changed: ${file}`);
  }
}
assert.deepEqual(identity(resolve('evidence/verification/organisation-v2-verification.exe')),reports[0].build);
const binary=await readFile(exe);assert.ok(binary.includes(Buffer.from('F:\\Photo Library')));
const versioned=`ORGANISATION V2 ${version}.exe`, stable='ORGANISATION V2.exe';
await copyFile(exe,versioned);await copyFile(exe,stable);
await copyFile(`src-tauri/target/release/bundle/nsis/ORGANISATION V2_${version}_x64-setup.exe`,'ORGANISATION V2 Setup.exe');
await writeFile('Open Image Viewer.cmd',`@echo off\r\nstart "" "%~dp0${versioned}" --image-viewer\r\n`);
await writeFile('Launch ORGANISATION V2.cmd',(await readFile('Launch ORGANISATION V2.cmd','utf8')).replace(/ORGANISATION V2(?: \d+\.\d+\.\d+)?\.exe/g,versioned));
const artifacts=await Promise.all([versioned,stable,'ORGANISATION V2 Setup.exe'].map(async file=>{const bytes=await readFile(file);return {path:resolve(file),bytes:bytes.length,sha256:hash(bytes).toUpperCase()};}));
assert.equal(artifacts[0].sha256,artifacts[1].sha256);assert.deepEqual(identity(resolve(stable)),build);
const delivery={version,build,artifacts,status:'PASS',frontendTests:331,frontendFiles:68,focusedTests:23,rustTests:149,nativeWorkflowChecks:reports[0].checks.length,nativeCatalogueChecks:reports[1].checks.length,nativeViewerChecks:reports[2].checks.length,nativeRecycleChecks:reports[3].checks.length,nativeBuild:reports[0].build,sourceInputsVerified:true,report:'docs/WORKFLOW-AUDIT-PASS2-2026-11-06.md',limits:'The native executable uses isolated storage. Production was checked through its storage-free build identity, complete input manifest and artifact hashes, not launched against the live library.'};
await writeFile('evidence/verification/pass2-production-inputs.sha256',productionManifest);
await writeFile('evidence/verification/pass2-delivery.json',JSON.stringify(delivery,null,2));
const previous=await json('evidence/delivery.json');
await writeFile('evidence/delivery.json',JSON.stringify({...previous,version,build,artifacts,workflowAudit:delivery},null,2));
console.log(JSON.stringify(delivery,null,2));
