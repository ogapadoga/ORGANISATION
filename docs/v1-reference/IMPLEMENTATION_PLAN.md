# Implementation Plan

Codex should execute these phases in order.

## Phase 0 — Baseline

- inspect all handoff files;
- inspect reference image;
- verify Windows/Tauri prerequisites;
- scaffold Tauri + React + TypeScript in this repo if absent;
- establish formatting, linting, typecheck, test, and build commands;
- create `BUILD_REPORT.md` and update it as work progresses.

Exit criteria:
- blank app launches;
- development and release build pipelines are known.

## Phase 1 — Visual shell

Implement:
- application window;
- title;
- three pastel columns;
- responsive column grid;
- independent column scrolling;
- section labels;
- toolbar;
- focus mode;
- design tokens and typography.

Use fake portrait data only.

Exit criteria:
- visual structure closely resembles the reference;
- focus mode expands one section full width.

## Phase 2 — Database

Implement:
- SQLite setup;
- migrations;
- three seeded sections;
- portrait CRUD repository;
- settings repository;
- persistence across restart.

Exit criteria:
- create/edit/delete a fake record and see it persist.

## Phase 3 — Portrait cards

Implement:
- portrait grid;
- thumbnail;
- name;
- selection;
- hover actions;
- context menu;
- edit dialog;
- placeholder state;
- size slider.

Exit criteria:
- cards remain readable at compact and large sizes.

## Phase 4 — Folder linking

Implement:
- native folder picker;
- linked path storage;
- safe validation;
- open linked folder in Explorer;
- copy path;
- no-link state;
- missing-folder state;
- relink flow.

Exit criteria:
- folder with spaces/Unicode opens correctly;
- missing folder never crashes;
- delete card never deletes folder.

## Phase 5 — Thumbnail pipeline

Implement:
- native image picker;
- validate supported image;
- copy into app-owned storage;
- render via safe local asset mechanism;
- replace thumbnail;
- clean up app-owned thumbnail on card deletion.

Exit criteria:
- source image remains unchanged;
- card works after source image is moved/deleted.

## Phase 6 — Reordering and moving

Implement:
- drag within section;
- move between sections;
- persist order;
- keyboard-accessible alternate move action in context menu.

Exit criteria:
- order remains after restart.

## Phase 7 — Search and scale

Implement:
- name/notes search;
- 1,000-record development seed/fixture;
- virtualize where needed;
- lazy thumbnail loading;
- confirm acceptable responsiveness.

Exit criteria:
- 1,000 seeded records remain smooth on a normal desktop;
- architecture supports 10,000 total records.

## Phase 8 — Hardening

Test:
- missing external drive;
- broken thumbnail;
- empty database;
- path with apostrophe;
- Unicode path;
- long path/name;
- rapid view switching;
- repeated relink;
- reorder after filter/search;
- cancel every dialog;
- restart persistence.

Run:
- formatter;
- lint;
- typecheck;
- unit tests;
- Rust tests;
- release build.

## Phase 9 — Final polish

Compare directly with reference:
- heading proportions;
- gold;
- pastel backgrounds;
- grid density;
- name styling;
- whitespace;
- minimal control weight.

Do not add new features during this phase.

## Final deliverables

- working source;
- lockfiles;
- migrations;
- tests;
- README run/build instructions;
- `BUILD_REPORT.md`;
- successful Windows release build.
