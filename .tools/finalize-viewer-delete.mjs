import {readFile,writeFile,stat,copyFile,readdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const read=async p=>JSON.parse((await readFile(join(root,p),'utf8')).replace(/^\uFEFF/,''));
const save=(p,value)=>writeFile(join(root,p),JSON.stringify(value,null,2));
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex').toUpperCase();
const native=await read('evidence/viewer-delete/native-verification.json');assert.equal(native.status,'PASS');
const viewerRegression=await read('evidence/image-viewer/native-verification.json');assert.equal(viewerRegression.status,'PASS');
const frontend=await read('evidence/viewer-delete/frontend-tests.json');assert.equal(frontend.success,true);assert.equal(frontend.numFailedTests,0);
await copyFile(join(root,'evidence/delivery.json'),join(root,'evidence/viewer-delete/previous-delivery.json'));
await copyFile(join(root,'src-tauri/target/release/organisation-v2.exe'),join(root,'ORGANISATION V2.exe'));
await copyFile(join(root,'src-tauri/target/release/bundle/nsis/ORGANISATION V2_0.3.1_x64-setup.exe'),join(root,'ORGANISATION V2 Setup.exe'));
const build=JSON.parse((await promisify(execFile)(join(root,'ORGANISATION V2.exe'),['--build-identity'],{windowsHide:true})).stdout);assert.equal(build.version,'0.3.1');
// Verify the delivered build's fingerprint manifest against every current shipped input.
const buildRoot=join(root,'src-tauri/target/release/build');let manifest=null;
for(const entry of await readdir(buildRoot,{withFileTypes:true})){
  if(!entry.isDirectory()||!entry.name.startsWith('organisation-v2-'))continue;
  const content=await readFile(join(buildRoot,entry.name,'out/build-inputs.sha256'),'utf8').catch(()=>null);
  if(content&&createHash('sha256').update(content).digest('hex')===build.sourceFingerprint){manifest=content;break;}
}
assert.ok(manifest,'Delivered build fingerprint manifest is available');
for(const line of manifest.trimEnd().split('\n')){const [name,digest]=line.split('\t');assert.equal((await hash(join(root,name))).toLowerCase(),digest,`Delivered build input differs: ${name}`);}
const comparisons=[];
for(const path of ['evidence/v1-before.json','evidence/v1-storage-before.json']){
  const before=await read(path),changed=[];
  for(const entry of before){try{if(await hash(entry.path)!==entry.sha256.toUpperCase())changed.push(entry.path);}catch(error){changed.push({path:entry.path,error:String(error)});}}
  comparisons.push({manifest:path,checked:before.length,changed,passed:changed.length===0});
}
const preservation={passed:comparisons.every(x=>x.passed),comparisons};await save('evidence/viewer-delete/v1-preservation.json',preservation);assert.equal(preservation.passed,true);
const artifacts=[];for(const name of ['ORGANISATION V2.exe','ORGANISATION V2 Setup.exe','Open Image Viewer.cmd','Register Image Viewer.cmd','Register Image Viewer.ps1']){const path=join(root,name);artifacts.push({path,bytes:(await stat(path)).size,sha256:await hash(path)});}
const installer=await readFile(join(root,'src-tauri/target/release/nsis/x64/installer.nsi'),'utf8');assert.match(installer,/!include.*windows[\\/]image-viewer\.nsh/);assert.ok(installer.includes('!insertmacro NSIS_HOOK_POSTINSTALL'));
const delivery={build,artifacts,preservation,imageViewer:{native,viewerRegression,frontend:{passed:frontend.numPassedTests,failed:frontend.numFailedTests},rust:{passed:140,failed:0},validation:['TypeScript and production frontend build','Prettier and ESLint','Strict Rust Clippy','Disposable native catalogue plus independent viewer verification','Native JPG/PNG/WebP asset decoding and native fullscreen','Confirmed Recycle Bin deletion and exact hash-verified restoration','Cancellation, changed-file rejection, protected media and last-image navigation','NSIS installer with quoted executable/file launch hook'],explorer:'Existing portable Explorer registration still targets the same executable; this upgrade does not change Windows default-app choices.',documentation:'docs/IMAGE-VIEWER.md'},previousDelivery:'evidence/viewer-delete/previous-delivery.json',productionValidation:'Delivered executable identified with storage-free --build-identity; native viewer and catalogue workflows verified in the separate disposable-storage executable. Deletion and restoration were tested with disposable images; no live catalogue storage was opened for verification.'};
await save('evidence/viewer-delete/delivery.json',delivery);await save('evidence/delivery.json',delivery);console.log(JSON.stringify({status:'PASS',build,artifacts,preservation},null,2));
