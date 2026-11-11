import {readFile,writeFile,mkdir}from'node:fs/promises';
for(const path of ['package.json','package-lock.json','src-tauri/tauri.conf.json']){const data=JSON.parse(await readFile(path,'utf8'));data.version='0.3.1';if(data.packages)data.packages[''].version='0.3.1';await writeFile(path,JSON.stringify(data,null,2)+'\n');}
const path='scripts/verify-v2.mjs';await writeFile(path,(await readFile(path,'utf8')).replace("identity.version,'0.3.0'","identity.version,'0.3.1'"));
await mkdir('evidence/viewer-delete',{recursive:true});
