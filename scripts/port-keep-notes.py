from pathlib import Path
source = Path(r'C:\Codex\Collage Atelier')
target = Path('src/features/keep-notes')
board = (source/'src/features/projects/NotesBoard.tsx').read_text(encoding='utf-8')
board = board.replace('../../state/recoveryDrafts', './draft').replace('../canvas/toolDialog', './focus')
board = board.replace('import { ProjectPage }', 'import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";\nimport { registerNotesFlush } from "./draft";\nimport { ProjectPage }')
board = board.replace('  const close = async () => {', '  useEffect(() => registerNotesFlush(flush), [flush]);\n  const close = async () => {')
board = board.replace('        setLoaded(true);', '''        setLoaded(true);
        const pending = recoveryDrafts.list()[0];
        if (pending) {
          const current = v.find((note) => note.id === pending.draft.id);
          const conflict = (current?.revision ?? 0) !== (pending.base?.revision ?? 0);
          setEditor(conflict ? {...pending.draft, id: crypto.randomUUID(), revision:0, title: pending.draft.title.slice(0,180)+" (recovered copy)"} : pending.draft);
          if (conflict) recoveryDrafts.discard("project_note", pending.draft.id);
        }''')
board = board.replace('onClick={() => modify({ ...n, state: "trash" })}', 'onClick={() => setDeleting(n)}')
start = board.index('      {deleting && (')
board = board[:start]+'''      {deleting && <ProtectedDeleteModal title={deleting.state === "trash" ? "Delete note forever" : "Move note to Trash?"} onClose={() => !working && setDeleting(null)}>
        <p>{deleting.title || "Untitled note"}</p>
        <p>{deleting.state === "trash" ? "This permanently removes this note." : "You can restore this note from Trash."}</p>
        <button disabled={working} onClick={() => setDeleting(null)}>Cancel</button>
        <button disabled={working} onClick={() => void action(async () => {
          if(deleting.state === "trash") { await notes.delete(deleting); setValues((all) => all.filter((note) => note.id !== deleting.id)); }
          else saved(await notes.save({...deleting, state:"trash"}));
          setDeleting(null);
        })}>{deleting.state === "trash" ? "Delete forever" : "Move to Trash"}</button>
      </ProtectedDeleteModal>}
    </ProjectPage>
  );
}
'''
board=board.replace('Saved in\n          this project','Saved locally').replace('Loading project notes','Loading notes').replace('Everything stays with this project.','Everything stays on this computer.')
(target/'NotesBoard.tsx').write_text(board,encoding='utf-8')
service=(source/'src/features/projects/service.ts').read_text(encoding='utf-8')
service='import { invoke } from "@tauri-apps/api/core";\n'+service[service.index('export interface NoteItem'):]
(target/'service.ts').write_text(service,encoding='utf-8')
css=(source/'src/features/projects/projects.css').read_text(encoding='utf-8').replace('.project-page','.keep-notes-page')
css+='\nhtml[data-ui-theme="dark"] .keep-notes-page { --project-bg:#292929; --project-ink:#eee; --project-border:#666; --project-panel:#3a3a3a; --project-selected:#555; }\n'
(target/'notes.css').write_text(css,encoding='utf-8')
rust=(source/'src-tauri/src/project_notes.rs').read_text(encoding='utf-8')
rust=rust.replace('crate::canvas_history::transaction(conn)','conn.unchecked_transaction()').replace('crate::canvas_history::now()', 'std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_secs() as i64')
rust=rust.replace('canvas_preferences','settings').replace('SELECT key,value FROM','SELECT key,value_json FROM').replace('SELECT value FROM','SELECT value_json FROM').replace('CAST(value AS BLOB)','CAST(value_json AS BLOB)')
rust=rust.replace('INSERT INTO settings VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value', "INSERT INTO settings VALUES(?1,?2,datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at")
rust=rust.replace('INSERT OR IGNORE INTO settings VALUES(?1,?2)',"INSERT OR IGNORE INTO settings VALUES(?1,?2,datetime('now'))")
Path('src-tauri/src/keep_notes.rs').write_text(rust,encoding='utf-8')
test=(source/'src/features/projects/NotesBoard.test.tsx').read_text(encoding='utf-8').replace('../../state/recoveryDrafts','./draft')
(target/'NotesBoard.test.tsx').write_text(test,encoding='utf-8')
