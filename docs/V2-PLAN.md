# Verified baseline and V2 direction

Inspected 5 November 2026. Original: `C:\Codex\ORGANISATION`. Destination: `C:\Codex\ORGANISATION-V2`. Both resolved to separate ordinary directories; V2 was empty. V1 was not executed.

## Findings from source inspection

- Windows-first offline portrait catalogue with three configurable sections, all/focus/Zen views, virtualized camera canvas, selection, search, ordering, folder links and native Explorer opening.
- Portrait profiles, retained-source crop editing, clipboard photo installation, filename-based JPG/PNG import, inline name editing and folder linking.
- Boards; tags and independently themed shared collections; Room collection browsing; full-photo review and Navigator.
- Catalogue tools: undo/redo, retained Trash, bulk edits, advanced filters, saved views, duplicate and folder-health review, custom fields, comparison and contact sheets.
- Studio: projects/candidates, albums, named links, smart rules, explicit inbox scanning, CSV exchange, derived colour indexing and storage inspection.
- Local Notes, Feedback and Director's Desk. Portable backup, merge, replace, automatic backup and durable recovery.
- React 19/TypeScript/Vite frontend, Tauri 2/Rust backend, SQLite schema 7 with additive migrations. Typed IPC separates presentation from repository transactions and Windows APIs. Bundled fonts, Board artwork and 100 demonstration portrait images are available.

## Documentation gaps

The initial MVP rules and older README sections describe single-click selection, Enter opening folders, independent column scrolling and older Reset/zoom/pan behavior. Current source uses delayed single-click profile activation, explicit selection gestures, shared canvas movement and whole-roster Reset framing. Later dated reference documentation acknowledges these changes. Historical test counts and release claims are evidence for V1 only; V2 records its own results. No running behavior is claimed before V2 execution.

## Implementation

Retain the existing feature modules and schema rather than replace mature file-safety/recovery behavior. Redesign the main shell with a persistent archive navigation, grouped editing/tools, prominent import and add actions, search, readable count/status, and warm editorial styling across supporting pages while respecting saved collection themes. Give V2 separate package/product identity, application directory, WebView profile and debug environment variables. Validate storage roots before acquiring a library lock or initializing data; reject V1 locations and links. Launch only V2 using disposable fixtures. Do not import the original live database.
