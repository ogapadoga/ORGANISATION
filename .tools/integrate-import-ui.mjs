import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const root=resolve(import.meta.dirname,'..');if(root.toLowerCase()!=='c:\\codex\\organisation-v2')throw Error('Wrong workspace');
const file=join(root,'src/features/jpg-import/ImageImportDialog.tsx');let text=await readFile(file,'utf8');
text=text.replace('import { useState } from "react";','import { useEffect, useRef, useState } from "react";\nimport { isTauri } from "@tauri-apps/api/core";\nimport { getCurrentWindow } from "@tauri-apps/api/window";\nimport { runWorkspaceTask } from "../workspace/pending";\nimport { imageBatch, type BatchItem } from "./batch";');
text=text.replace('  const [destination, setDestination]',`  const keys = useRef(sources.map(() => crypto.randomUUID()));
  const savedKeys = useRef(new Set<string>());
  const job = useRef<string | null>(null);
  const stopped = useRef(false);
  const [paused, setPaused] = useState(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!busy || !isTauri()) return;
    const unlisten = getCurrentWindow().onCloseRequested(() => {
      stopped.current = true;
      if (job.current) void imageBatch.control(job.current, "cancel").catch(error => setError(String(error)));
    });
    void unlisten.catch(error => setError(String(error)));
    return () => { void unlisten.then(stop => stop(), error => setError(String(error))); };
  }, [busy]);
  const [destination, setDestination]`);
// The effect reads busy only after render initializes every state hook.
const start=text.indexOf('  async function save()'),end=text.indexOf('  return (',start);
if(start<0||end<0)throw Error('Missing import function');
text=text.slice(0,start)+`  async function save() {
    if (invalid >= 0 || (portrait && sources.length !== 1)) return;
    setBusy(true); setError(""); setPaused(false); setStopping(false); stopped.current = false;
    const jobId = crypto.randomUUID(); job.current = jobId;
    let unlisten: (() => void) | undefined;
    let base = savedKeys.current.size;
    try {
      await runWorkspaceTask(async () => {
        try {
          if (portrait) {
            const source=sources[0];
            const input:PortraitInput={id:portrait.id,sectionId:portrait.sectionId,displayName:useFilename?names[0]!:portrait.displayName,linkedFolderPath:portrait.linkedFolderPath,notes:portrait.notes,tagIds:portrait.tagIds};
            if(typeof source==="string") await catalogue.save(input,source);
            else await catalogue.saveImageBytes(input,Array.from(new Uint8Array(await source.arrayBuffer())));
            savedKeys.current.add(keys.current[0]); setProgress(1);
          } else {
            unlisten=await imageBatch.progress(jobId,completed=>setProgress(base+completed));
            let cursor=0;
            while(cursor<sources.length&&!stopped.current) {
              const items:BatchItem[]=[];let rawBytes=0;
              while(cursor<sources.length&&items.length<24) {
                const index=cursor,source=sources[index],key=keys.current[index];
                if(savedKeys.current.has(key)){cursor++;continue;}
                if(source instanceof File && items.length && rawBytes+source.size>32*1024*1024)break;
                cursor++;let payload:BatchItem["source"];
                if(typeof source==="string")payload={kind:"path",path:source};
                else {rawBytes+=source.size;payload={kind:"bytes",bytes:Array.from(new Uint8Array(await source.arrayBuffer()))};}
                items.push({key,input:{id:null,sectionId:destination,displayName:names[index]!,linkedFolderPath:null,notes:""},source:payload});
              }
              if(!items.length||stopped.current)break;
              base=savedKeys.current.size;
              const result=await imageBatch.run(jobId,items);
              for(const item of result.results)if(item.status==="saved")savedKeys.current.add(item.key);
              setProgress(savedKeys.current.size);
              const failed=result.results.find(item=>item.status==="error");
              if(failed)throw new Error(failed.error??"An image could not be imported.");
              if(result.results.some(item=>item.status==="cancelled")){stopped.current=true;break;}
            }
          }
          await onSaved();
          if(savedKeys.current.size===sources.length)onClose();
          else setError("Import stopped. Saved portraits are retained; continue to import the remaining images.");
        } finally {
          unlisten?.();
          if(!portrait)await imageBatch.control(jobId,"finish");
        }
      });
    } catch(error) {
      try{await onSaved();setError(savedKeys.current.size+" of "+sources.length+" saved. "+String(error));}
      catch(refreshError){setError(String(error)+" Catalogue refresh failed: "+String(refreshError));}
    } finally {job.current=null;setBusy(false);setPaused(false);setStopping(false);}
  }
  async function control(action:"pause"|"resume"|"cancel") {
    if(!job.current)return;
    try{if(action==="cancel"){stopped.current=true;setStopping(true);}await imageBatch.control(job.current,action);setPaused(action==="pause");}
    catch(error){setError(String(error));setStopping(false);}
  }
  const remaining=sources.filter((_,index)=>!savedKeys.current.has(keys.current[index]));
`+text.slice(end);
text=text.replace('Importing {Math.min(progress + 1, sources.length)} of {sources.length}\n          …','{stopping ? "Stopping after active images finish…" : paused ? "Paused. Active image preparation may finish before resuming." : `Importing \x24{progress} of \x24{sources.length}…`}');
text=text.replace('        <button disabled={busy} onClick={onClose}>',`        {busy&&!portrait&&<><button disabled={stopping} onClick={()=>void control(paused?"resume":"pause")}>{paused?"Resume":"Pause"}</button><button disabled={stopping} onClick={()=>void control("cancel")}>Stop import</button></>}
        <button disabled={busy} onClick={onClose}>`);
await writeFile(file,text);console.log('Parallel import UI with progress, pause, stop and retry integrated.');
