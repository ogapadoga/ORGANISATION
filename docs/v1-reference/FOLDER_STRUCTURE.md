# Suggested Project Structure

After Codex scaffolds the real app, aim for something close to:

```text
organisation-desktop/
├─ AGENTS.md
├─ README.md
├─ BUILD_REPORT.md
├─ package.json
├─ package-lock.json
├─ vite.config.ts
├─ tsconfig.json
├─ reference/
│  └─ organisation-reference.png
├─ docs/
│  └─ ...
├─ src/
│  ├─ main.tsx
│  ├─ App.tsx
│  ├─ app/
│  ├─ components/
│  │  ├─ PortraitCard/
│  │  ├─ PortraitGrid/
│  │  ├─ SectionColumn/
│  │  ├─ Toolbar/
│  │  ├─ PortraitDialog/
│  │  └─ ContextMenu/
│  ├─ features/
│  │  ├─ portraits/
│  │  ├─ sections/
│  │  ├─ search/
│  │  └─ settings/
│  ├─ services/
│  │  ├─ db/
│  │  ├─ folders/
│  │  └─ thumbnails/
│  ├─ state/
│  ├─ styles/
│  │  ├─ tokens.css
│  │  └─ globals.css
│  └─ types/
└─ src-tauri/
   ├─ Cargo.toml
   ├─ tauri.conf.json
   ├─ capabilities/
   ├─ migrations/
   └─ src/
      ├─ lib.rs
      ├─ error.rs
      └─ commands/
         ├─ folders.rs
         └─ thumbnails.rs
```

Keep feature modules small. Do not create giant `App.tsx`, `lib.rs`, or catch-all utility files.
