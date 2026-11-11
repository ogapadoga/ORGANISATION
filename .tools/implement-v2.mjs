import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const root = resolve(import.meta.dirname, '..');
if (root.toLowerCase() !== 'c:\\codex\\organisation-v2') throw Error('Wrong V2 workspace');
const read = p => readFile(join(root,p),'utf8');
const write = (p,s) => writeFile(join(root,p),s);
const edit = async (p,a,b) => { const s=await read(p); if(!s.includes(a)) throw Error(`Missing replacement in ${p}: ${a}`); await write(p,s.replace(a,b)); };
const pkg = JSON.parse(await read('package.json'));
pkg.name = 'organisation-v2'; pkg.version='0.2.0';
pkg.scripts = {dev:'vite --host 127.0.0.1',build:'tsc -b && vite build',typecheck:'tsc -b --pretty false',test:'vitest run',lint:'eslint src',format:'prettier --write src *.json *.ts index.html','format:check':'prettier --check src *.json *.ts index.html',tauri:'tauri','test:rust':'cargo test --manifest-path src-tauri/Cargo.toml --lib',check:'npm run format:check && npm run lint && npm run typecheck && npm test && npm run build','build:desktop':'tauri build --bundles nsis','test:native':'node scripts/verify-v2.mjs'};
await write('package.json',JSON.stringify(pkg,null,2)+'\n');
const lock=JSON.parse(await read('package-lock.json')); lock.name=pkg.name; lock.version=pkg.version; lock.packages[''].name=pkg.name; lock.packages[''].version=pkg.version; await write('package-lock.json',JSON.stringify(lock,null,2)+'\n');
for (const [file,suffix,label] of [['tauri.conf.json','','ORGANISATION V2'],['tauri.laptop.conf.json','.laptop','ORGANISATION V2 Laptop'],['tauri.stress.conf.json','.stresstest','ORGANISATION V2 Stress Test']]) {
 const c=JSON.parse(await read('src-tauri/'+file)); c.productName=label; c.identifier='com.local.organisation.v2'+suffix; if(!suffix)c.version='0.2.0'; c.app.windows[0].title=label; if(!suffix) {c.app.windows[0].width=1520;c.app.windows[0].height=980;} await write('src-tauri/'+file,JSON.stringify(c,null,2)+'\n');
}
let cargo=await read('src-tauri/Cargo.toml'); cargo=cargo.replace('name = "organisation"','name = "organisation-v2"').replace('version = "0.1.0"','version = "0.2.0"').replace('default-run = "organisation"','default-run = "organisation-v2"'); cargo=cargo.replace(/\[\[bin\]\]\s*name = "organisation(?:-diagnostics|-refactored)?"\s*path = "src\/main.rs"/g,''); cargo += '\n[[bin]]\nname = "organisation-v2"\npath = "src/main.rs"\n'; await write('src-tauri/Cargo.toml',cargo);
await edit('src-tauri/Cargo.lock','name = "organisation"\nversion = "0.1.0"','name = "organisation-v2"\nversion = "0.2.0"');
await edit('src-tauri/src/diagnostics.rs','application: "ORGANISATION",','application: "ORGANISATION V2",');
await edit('index.html','<title>ORGANISATION</title>','<title>ORGANISATION V2</title>');
for (const file of ['src-tauri/src/stress.rs','src-tauri/src/folders.rs']) {let s=await read(file);s=s.replaceAll('com.local.organisation.stresstest','com.local.organisation.v2.stresstest').replaceAll('ORGANISATION_DATA_DIR','ORGANISATION_V2_DATA_DIR');await write(file,s);}
let lib=await read('src-tauri/src/lib.rs'); lib='mod v2_storage;\n'+lib;
lib=lib.replace('    tauri::Builder::default()', '    v2_storage::prepare_webview().expect("V2 browser profile must be isolated");\n    tauri::Builder::default()');
lib=lib.replaceAll('com.local.organisation.laptop','com.local.organisation.v2.laptop').replaceAll('ORGANISATION_DATA_DIR','ORGANISATION_V2_DATA_DIR').replaceAll('ORGANISATION_SEED','ORGANISATION_V2_SEED');
lib=lib.replace('            let root = restore_recovery::resolve_root(&root)', '            v2_storage::validate_catalogue(&root, &app.path().app_local_data_dir()?)\n                .map_err(std::io::Error::other)?;\n            let root = restore_recovery::resolve_root(&root)'); await write('src-tauri/src/lib.rs',lib);
let toolbar=await read('src/components/Toolbar.tsx'); toolbar=toolbar.slice(0,toolbar.indexOf('export function Toolbar'));
toolbar=toolbar.replace('import { SidebarResizeHandle } from "../features/sidebar/SidebarResizeHandle";\n','').replace('interface Props {','export interface ToolbarProps {\n  onAdd: () => void;\n  matchCount: number;');
toolbar+=`export function Toolbar(p: ToolbarProps) {
return <header className="masthead v2-masthead">
  <div className="v2-heading"><span className="v2-eyebrow">YOUR PERSONAL ARCHIVE</span><h1>Portrait catalogue<span>.</span></h1><p>A place for every face. A little room to discover.</p></div>
  <div className="v2-header-actions"><button className="v2-secondary" onClick={p.onImportImages}><Icon name="folder" size={16}/> Import images</button><button className="v2-primary" onClick={p.onAdd}><Icon name="plus" size={17}/> Add portrait</button></div>
  <div className="v2-catalogue-bar">
    <nav aria-label="Section focus"><button aria-label="ALL" aria-pressed={!p.focus} onClick={()=>p.onFocus(null)}>All portraits</button>{p.sections.map(s=><button key={s.id} aria-pressed={p.focus===s.id} onClick={()=>p.onFocus(s.id)} onContextMenu={e=>{e.preventDefault();p.onCategoryMenu(s);}} onKeyDown={e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();p.onCategoryMenu(s);}}}><i style={{background:s.color}}/>{s.name}</button>)}</nav>
    <label className="search"><Icon name="search" size={16}/><input aria-label="Search portraits" placeholder="Search names & notes…" value={p.query} onChange={e=>p.onQuery(e.target.value)}/>{p.query&&<button aria-label="Clear search" onClick={()=>p.onQuery('')}>×</button>}</label>
  </div>
  <div className="v2-view-bar"><span className="v2-count">{p.query ? p.matchCount + ' matches' : p.portraitCount + ' portraits'}<span> / {p.sections.length} sections</span></span><div className="v2-view-actions">
    <button onClick={p.onReview} disabled={p.reviewDisabled} aria-label="Review portraits">Review</button><button aria-label="Navigator" aria-pressed={p.navigatorVisible} onClick={p.onNavigator}>Navigator</button><button aria-label="Zoom tool" aria-pressed={p.zoomTool} title="Drag right to zoom in; left to zoom out" onClick={p.onZoomTool}>Zoom</button><button onClick={p.onResetView}>Reset view</button><button aria-label="Enter Zen Mode" onClick={p.onZen}><Icon name="zen" size={15}/></button>
    <details className="v2-tool-menu"><summary>Edit & tools</summary><div className="v2-tool-popover"><h3>Editing modes</h3><EditingModeToggles installation={p.installation} naming={p.naming} linking={p.linking}/>{p.workspace&&<><h3>Catalogue tools</h3><div className="v2-tool-grid"><button onClick={p.workspace.onUndo} disabled={p.workspace.busy||!p.workspace.history.some(h=>h.applied)}>Undo</button><button onClick={p.workspace.onRedo} disabled={p.workspace.busy||!p.workspace.history.some(h=>!h.applied)}>Redo</button><button aria-pressed={p.workspace.selecting} onClick={p.workspace.onSelect}>Select portraits</button><button onClick={()=>p.workspace?.onTools('bulk')}>Edit {p.workspace.selected} selected</button><button onClick={()=>p.workspace?.onTools('filters')}>Filters{p.workspace.filtered?' · on':''}</button><button onClick={()=>p.workspace?.onTools('views')}>Saved views</button><button onClick={()=>p.workspace?.onTools('compare')}>Compare</button><button onClick={()=>p.workspace?.onTools('history')}>Catalogue tools</button></div></>}<h3>View & category</h3><div className="v2-tool-grid"><button aria-label="Momentum Pan" aria-expanded={p.momentumOpen} onClick={p.onMomentum}>Momentum Pan</button><button onClick={p.onRoom}>Collection Room</button><button onClick={p.onSettings}>Settings</button><button className="v2-danger" onClick={p.onDeleteAll} disabled={p.deleteAllDisabled} title="Select a category to remove its portraits">Delete all</button></div></div></details>
  </div></div>
</header>;
}\n`;
await write('src/components/Toolbar.tsx',toolbar);
let app=await read('src/App.tsx'); app='import { ArchiveRail } from "./components/ArchiveRail";\n'+app;
app=app.replace('import "./styles/dark-theme.css";','import "./styles/dark-theme.css";\nimport "./styles/v2.css";');
app=app.replace('className="appearance-root"','className={\x60appearance-root archive-shell\x24{zenMode ? " archive-zen" : ""}\x24{sidebarCollapsed ? " archive-collapsed" : ""}\x60}');
app=app.replace('style={appearanceStyle(data.settings)}','style={{...appearanceStyle(data.settings), "--archive-rail-width": \x60\x24{sidebarCollapsed ? 64 : sideWidth}px\x60} as import("react").CSSProperties}');
const marker='                      <div\n                        className={\x60app editorial-gallery';
if(!app.includes(marker))throw Error('App insertion not found');
app=app.replace(marker,`                      <ArchiveRail page={page} count={portraits.length} collections={tagData.tags.length} boardsName={String(data.settings.boards_name || "Boards")}
                        sidebar={{width:sideWidth,collapsed:sidebarCollapsed,onWidth:width=>persist({sidebar_width:width},[],true),onToggle:()=>{canvas.stopMotion();persist({sidebar_collapsed:!sidebarCollapsed});},onFlush:flushSettingsInBackground,onBegin:()=>{canvas.stopMotion();profileActivation?.cancel();}}}
                        onNavigate={navigate} onTags={openTagsHub} onStudio={()=>{setStudio({tab:"projects"});navigate("power");}}
                        onNotes={()=>setKeepNotes(true)} onDirector={()=>setDirectorOpen(true)} onSettings={()=>setSettings(true)} onCommands={()=>setCommandsOpen(true)}
                        theme={theme} onThemeChange={()=>persist({ui_theme:theme==="dark"?"light":"dark"})}/>
                      <div className="v2-workspace">
`+marker);
app=app.replace('                        <Toolbar\n','                        <Toolbar\n                          onAdd={() => add(focus ?? sections[0].id)}\n                          matchCount={filtered.filter(p => !focus || p.sectionId === focus).length}\n');
const end='                    </div>\n                  </TagContext.Provider>';
if(!app.includes(end))throw Error('App closing not found');app=app.replace(end,'                      </div>\n'+end);await write('src/App.tsx',app);
// Retain copied V1 scripts as reference. Only new V2 entry points are supported.
console.log('V2 identity, storage hooks, navigation and catalogue toolbar written.');
