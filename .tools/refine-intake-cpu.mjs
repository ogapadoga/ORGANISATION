import{readFile,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';
const root=resolve(import.meta.dirname,'..');if(root.toLowerCase()!=='c:\\codex\\organisation-v2')throw Error('Wrong workspace');
const file=join(root,'src-tauri/src/power/intake.rs');let s=await readFile(file,'utf8');
s=s.replace('use std::fs;','use std::fs;\nfn source_paths(conn:&Connection)->DbResult<Vec<String>> {conn.prepare("SELECT COALESCE(c.source_path,p.thumbnail_path) FROM portraits p LEFT JOIN portrait_crops c ON c.portrait_id=p.id WHERE COALESCE(c.source_path,p.thumbnail_path) IS NOT NULL UNION SELECT source_path FROM portrait_photos ORDER BY 1").map_err(db_error)?.query_map([],|r|r.get(0)).map_err(db_error)?.collect::<Result<Vec<_>,_>>().map_err(db_error)}');
const pattern=/let sources:Vec<String>=state\.with_db\(\|db\|db\.conn\.prepare\("SELECT COALESCE\(c\.source_path,p\.thumbnail_path\)[^\n]+?\)\?;/g;
let matches=0;s=s.replace(pattern,()=>{matches++;return 'let sources=state.with_db(|db|source_paths(&db.conn))?;';});if(matches!==2)throw Error('Unexpected source-query count '+matches);
const a=s.indexOf('        if !allow_duplicate {',s.indexOf('    let result ='));
const b=s.indexOf('        let _memory',a);
s=s.slice(0,a)+`        let sources=if !allow_duplicate {state.with_db(|db|source_paths(&db.conn))?}else{Vec::new()};
        let duplicate=if !allow_duplicate {
            let paths=sources.iter().filter_map(|s|crate::thumbnails::safe_owned_path(&state.root,s)).collect();
            crate::fingerprints::many(&state.root,paths)?.into_iter().any(|value|value.is_ok_and(|value|value==hash))
        }else{false};
`+s.slice(b);
const marker='        let source = crate::crops::write(&state.root, &image)?;';
s=s.replace(marker,'        if duplicate{return Err("Exact photo already exists. Choose Import duplicate explicitly, or Skip.".into());}\n'+marker);
s=s.replace('let tx=db.conn.transaction().map_err(db_error)?;\n   if !allow_duplicate', 'let tx=db.conn.transaction().map_err(db_error)?;\n   if !allow_duplicate && source_paths(&tx)?!=sources{return Err("Catalogue photos changed during duplicate checking. Retry this inbox item.".into());}\n   if !allow_duplicate');
await writeFile(file,s);console.log('Inbox input validation order retained; source references revalidated at commit.');
