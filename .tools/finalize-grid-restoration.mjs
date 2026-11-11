import{readFile,writeFile,stat,copyFile}from'node:fs/promises';
import{execFile}from'node:child_process';import{promisify}from'node:util';
import{resolve,join}from'node:path';import{createHash}from'node:crypto';import assert from'node:assert/strict';
const root=resolve(import.meta.dirname,'..');assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const read=async p=>JSON.parse((await readFile(join(root,p),'utf8')).replace(/^\uFEFF/,''));
const save=(p,value)=>writeFile(join(root,p),JSON.stringify(value,null,2));
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex').toUpperCase();
const check=await read('evidence/grid-restoration/verification.json');assert.equal(check.status,'PASS');
const prior=await read('evidence/delivery.json');await save('evidence/grid-restoration/previous-delivery.json',prior);
await copyFile(join(root,'src-tauri/target/release/organisation-v2.exe'),join(root,'ORGANISATION V2.exe'));
await copyFile(join(root,'src-tauri/target/release/bundle/nsis/ORGANISATION V2_0.2.1_x64-setup.exe'),join(root,'ORGANISATION V2 Setup.exe'));
const build=JSON.parse((await promisify(execFile)(join(root,'ORGANISATION V2.exe'),['--build-identity'],{windowsHide:true})).stdout);assert.equal(build.version,'0.2.1');
const comparisons=[];for(const manifest of ['evidence/v1-before.json','evidence/v1-storage-before.json']){const before=await read(manifest),changed=[];for(const entry of before){try{if(await hash(entry.path)!==entry.sha256.toUpperCase())changed.push(entry.path);}catch(error){changed.push({path:entry.path,error:String(error)});}}comparisons.push({manifest,checked:before.length,changed,passed:changed.length===0});}
const preservation={passed:comparisons.every(x=>x.passed),comparisons};await save('evidence/grid-restoration/v1-preservation.json',preservation);assert.equal(preservation.passed,true);
const artifacts=[];for(const name of ['ORGANISATION V2.exe','ORGANISATION V2 Setup.exe']){const path=join(root,name);artifacts.push({path,bytes:(await stat(path)).size,sha256:await hash(path)});}
const delivery={...prior,build,artifacts,preservation,gridRestoration:{changedFile:'src/styles/v2.css',change:'Removed the dotted background override; inherited original V1 48px square line grid in light and dark mode.',verification:check,validation:['Prettier check','TypeScript and production frontend build','Isolated native visual inspection in light and dark mode','Production executable and NSIS build'],priorSourceFingerprint:prior.build.sourceFingerprint},productionValidation:'Delivered binary identity captured without opening storage. Grid visually checked in the rebuilt disposable-storage desktop app. Existing CPU feature verification is retained from the preceding functional release; only two CSS declarations changed.'};
await save('evidence/grid-restoration/delivery.json',delivery);await save('evidence/delivery.json',delivery);console.log(JSON.stringify({status:'PASS',buildId:build.buildId,artifacts,preservation},null,2));
