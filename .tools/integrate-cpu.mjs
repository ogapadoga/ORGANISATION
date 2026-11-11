import{readFile,writeFile}from'node:fs/promises';
import{resolve,join}from'node:path';
const root=resolve(import.meta.dirname,'..');if(root.toLowerCase()!=='c:\\codex\\organisation-v2')throw Error('Wrong workspace');
async function edit(file,fn){const before=await readFile(join(root,file),'utf8');const after=fn(before);if(before===after)throw Error('No change '+file);await writeFile(join(root,file),after);}
await edit('src-tauri/src/lib.rs',s=>s.replace('mod commands;','mod commands;\nmod compute;\nmod fingerprints;\nmod image_batch;').replace('            commands::save_portrait,','            image_batch::import_portrait_batch,\n            image_batch::control_image_import,\n            commands::save_portrait,'));
await edit('src-tauri/src/crops.rs',s=>s.replace('fn decode(bytes:', 'pub(crate) fn decode(bytes:').replaceAll('tauri::async_runtime::spawn_blocking(move || {','crate::compute::spawn_foreground(move || {'));
await edit('src-tauri/src/commands.rs',s=>{
 const at=s.indexOf('pub async fn save_portrait(');return s.slice(0,at)+s.slice(at).replaceAll('tauri::async_runtime::spawn_blocking(move || {','crate::compute::spawn_foreground(move || {');
});
await edit('src-tauri/src/power/intake.rs',s=>{
 s=s.replace('use sha2::{Digest, Sha256};\n','');
 const begin=s.indexOf('pub fn fingerprint('),end=s.indexOf('pub fn scan(',begin);s=s.slice(0,begin)+s.slice(end);
 const a=s.indexOf('    let existing: HashSet<String>'),b=s.indexOf('    let mut candidates',a);
 s=s.slice(0,a)+`    let paths=sources.iter().filter_map(|s|crate::thumbnails::safe_owned_path(&state.root,s)).collect();
    let existing:HashSet<String>=crate::fingerprints::many(&state.root,paths)?.into_iter().filter_map(Result::ok).collect();
`+s.slice(b);
 s=s.replace('            let result = fingerprint(&path);\n            candidates.push((path, result));','            candidates.push(path);');
 s=s.replace('    candidates.sort_by(|a, b| a.0.cmp(&b.0));',`    candidates.sort();
    let hashes=crate::fingerprints::many(&state.root,candidates.clone())?;
    let candidates:Vec<_>=candidates.into_iter().zip(hashes).collect();
    crate::fingerprints::flush(&state.root);`);
 s=s.replace('        if fingerprint(Path::new(&path))? != hash {\n            return Err("Image changed after scan. Rescan this folder before importing.".into());\n        }\n','');
 const a2=s.indexOf('            for source in sources {'),b2=s.indexOf('        let image = crate::crops::read',a2);
 s=s.slice(0,a2)+`            let paths=sources.iter().filter_map(|s|crate::thumbnails::safe_owned_path(&state.root,s)).collect();
            if crate::fingerprints::many(&state.root,paths)?.into_iter().any(|value|value.is_ok_and(|value|value==hash)) {
                return Err("Exact photo already exists. Choose Import duplicate explicitly, or Skip.".into());
            }
        }
        let _memory=crate::compute::file_memory(Path::new(&path))?;
`+s.slice(b2);
 s=s.replace('        let source = crate::crops::write(&state.root, &image)?;',`        if crate::fingerprints::pixels(&image)!=hash{return Err("Image changed after scan. Rescan this folder before importing.".into());}
        let source = crate::crops::write(&state.root, &image)?;`);
 s=s.replace('    result\n}\n','    crate::fingerprints::flush(&state.root);\n    result\n}\n');return s;
});
console.log('Native shared executor, batch IPC and cached inbox fingerprinting integrated.');
