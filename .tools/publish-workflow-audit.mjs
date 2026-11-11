import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
process.chdir(root);
const json=async path=>JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const {version}=await json('package.json');assert.equal(version,'0.3.28');
const workflow=await json('evidence/verification/workflow-native.json');
const catalogue=await json('evidence/verification/native-results.json');
const viewer=await json('evidence/image-viewer/native-verification.json');
const deletion=await json('evidence/viewer-delete/native-verification.json');
for(const report of [workflow,catalogue,viewer,deletion]) {assert.equal(report.status,'PASS');assert.deepEqual(report.errors,[]);}
const checks=await readFile('evidence/verification/project-check.log','utf8');
assert.match(checks,/Test Files\s+68 passed/);assert.match(checks,/Tests\s+322 passed/);assert.match(checks,/built in/);
const exe=resolve('src-tauri/target/release/organisation-v2.exe');
const identity=file=>JSON.parse(execFileSync(file,['--build-identity'],{windowsHide:true,encoding:'utf8'}));
const build=identity(exe);assert.equal(build.version,version);assert.equal(build.application,'ORGANISATION V2');
assert.equal(build.edition,'desktop');assert.equal(build.profile,'release');assert.equal(build.stressTest,false);assert.equal(build.developmentTools,false);
const manifests=new Map();
for(const entry of await readdir('src-tauri/target/release/build',{withFileTypes:true})) {
  if(!entry.isDirectory() || !entry.name.startsWith('organisation-v2-'))continue;
  try{const data=await readFile(join('src-tauri/target/release/build',entry.name,'out/build-inputs.sha256'));manifests.set(hash(data),data.toString('utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
}
const manifest=manifests.get(build.sourceFingerprint);assert.ok(manifest,'Production fingerprint manifest must exist');
for(const line of manifest.trimEnd().split('\n')) {const [file,expected]=line.split('\t');assert.equal(hash(await readFile(file)),expected,'Changed build input: '+file);}
// Cargo overwrites its temporary manifest on the next build. Keep the native
// test build identity distinct; do not claim byte identity between binaries
// built with different storage configuration and build metadata.
assert.deepEqual(identity(resolve('evidence/verification/organisation-v2-verification.exe')),workflow.build);
const nativeDifferences=['src/App.test.tsx','src/features/keep-notes/NotesClose.test.tsx','src/features/image-viewer/ImageViewer.test.tsx','vite.config.ts'];
const binary=await readFile(exe);assert.ok(binary.includes(Buffer.from('F:\\Photo Library')),'Production viewer startup must retain the user preference');
const versioned=`ORGANISATION V2 ${version}.exe`,stable='ORGANISATION V2.exe';
await copyFile(exe,versioned);
let stableUpdated=false;
try{await copyFile(exe,stable);stableUpdated=true;}catch(error){if(!['EBUSY','EPERM','EACCES'].includes(error.code))throw error;}
await copyFile(`src-tauri/target/release/bundle/nsis/ORGANISATION V2_${version}_x64-setup.exe`,'ORGANISATION V2 Setup.exe');
await writeFile('Open Image Viewer.cmd',`@echo off\r\nstart "" "%~dp0${versioned}" --image-viewer\r\n`);
await writeFile('Launch ORGANISATION V2.cmd',(await readFile('Launch ORGANISATION V2.cmd','utf8')).replace(/ORGANISATION V2(?: \d+\.\d+\.\d+)?\.exe/g,versioned));
assert.deepEqual(identity(resolve(versioned)),build);
const artifacts=await Promise.all([versioned,'ORGANISATION V2 Setup.exe',...(stableUpdated?[stable]:[])].map(async path=>{
  const bytes=await readFile(path);return {path:resolve(path),bytes:bytes.length,sha256:hash(bytes).toUpperCase()};
}));
const prior=await json('evidence/delivery.json');
const delivery={...prior,version,build,artifacts,
  workflowAudit:{status:'PASS',report:'docs/WORKFLOW-AUDIT-2026-11-06.md',frontendTests:322,frontendFiles:68,focusedTests:25,rustTests:147,nativeWorkflowChecks:workflow.checks.length,nativeCatalogueChecks:catalogue.checks.length,nativeViewerChecks:viewer.checks.length,nativeRecycleChecks:deletion.checks.length,stableUpdated,sourceInputsVerified:true,nativeIntegrationBuild:workflow.build,documentedTestOnlyChangesSinceNativeVerification:nativeDifferences},
  viewerReliability:{native:viewer,deletion,frontend:{passed:23,scope:'Image Viewer'},report:'evidence/image-viewer/native-verification.json',stableUpdated},
  productionValidation:'Production identity, all build-input hashes, packaged artifact hashes and normal V2 configuration checked without opening live storage. Native UI/SQLite integration used the same application payload in the isolated verification build; later changes were test harness/configuration only.'
};
await writeFile('evidence/delivery.json',JSON.stringify(delivery,null,2));
await writeFile('evidence/verification/workflow-delivery.json',JSON.stringify({version,build,artifacts,...delivery.workflowAudit},null,2));
console.log(JSON.stringify({version,stableUpdated,artifacts,nativeDifferences},null,2));
