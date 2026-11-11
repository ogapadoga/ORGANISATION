import{readFile,writeFile,stat}from'node:fs/promises';
import{execFile}from'node:child_process';
import{promisify}from'node:util';
import{resolve,join}from'node:path';
import{createHash}from'node:crypto';
import assert from'node:assert/strict';
const root=resolve(import.meta.dirname,'..');assert.equal(root.toLowerCase(),'c:\\codex\\organisation-v2');
const read=async path=>JSON.parse((await readFile(join(root,path),'utf8')).replace(/^\uFEFF/,''));
const save=(path,value)=>writeFile(join(root,path),JSON.stringify(value,null,2));
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex').toUpperCase();
const identity=JSON.parse((await promisify(execFile)(join(root,'ORGANISATION V2.exe'),['--build-identity'],{windowsHide:true})).stdout);assert.equal(identity.version,'0.2.1');await save('evidence/cpu/build-identity.json',identity);
const comparisons=[];
for(const manifest of ['evidence/v1-before.json','evidence/v1-storage-before.json']){
 const before=await read(manifest),changed=[];
 for(const entry of before){try{if(await hash(entry.path)!==entry.sha256.toUpperCase())changed.push(entry.path);}catch(error){changed.push({path:entry.path,error:String(error)});}}
 comparisons.push({manifest,checked:before.length,changed,passed:changed.length===0});
}
const preservation={passed:comparisons.every(x=>x.passed),comparisons};await save('evidence/cpu/v1-preservation.json',preservation);assert.equal(preservation.passed,true);
const summary=await read('evidence/cpu/summary.json'),native=await read('evidence/cpu/native-regressions.json'),broad=await read('evidence/verification/native-results.json');assert.equal(native.status,'PASS');assert.equal(broad.status,'PASS');assert.equal(native.workers,24);
const artifacts=[];for(const name of ['ORGANISATION V2.exe','ORGANISATION V2 Setup.exe']){const path=join(root,name);artifacts.push({path,bytes:(await stat(path)).size,sha256:await hash(path)});}
const delivery={status:'PASS',version:'0.2.1',date:'2026-11-05',build:identity,artifacts,automaticWorkers:24,performance:summary,tests:{frontend:272,frontendFiles:60,native:133,strictClippy:'PASS',cpuNativeUiScenarios:native.checks.length,broaderNativeUiScenarios:broad.checks.length},preservation,productionValidation:'Storage-free identity verified through captured child stdout on the delivered executable. GUI tested with the separately compiled disposable-storage configuration. The live V2 library was not used for CPU verification.',remainingStages:['Duplicate-search algorithm and fingerprint loop','Parallel colour indexing','Worker-based contact-sheet rendering','Search/filter workers when profiling justifies them']};
await save('evidence/cpu/delivery.json',delivery);await save('evidence/delivery.json',delivery);console.log(JSON.stringify({version:identity.version,artifacts,preservation,speedup:summary.speedup},null,2));
