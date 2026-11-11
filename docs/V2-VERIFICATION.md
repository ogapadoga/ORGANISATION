# V2 verification — 5 November 2026

This document records the initial V2 delivery. Version **0.2.1** adds the CPU-performance milestone; its current results are **272 frontend tests, 133 native tests, strict Clippy, the nine broader native scenarios and four additional CPU/import UI scenarios**. See `CPU-PERFORMANCE.md` and `evidence/cpu/` for the implementation, calibrated measurements, final release identity and preservation audit. Historical test totals below describe the initial delivery.

## Source and architecture

V1 was inspected read-only. Source, bundled demo images, Board artwork, fonts, migrations and dependencies were copied into the empty V2 workspace. No original executable, database or user library was used for verification. Existing typed IPC, native file validation, transactional repository, accepted-task close barrier, media ownership and durable restore protocols were retained. V2 adds a persistent navigation rail and replaces the catalogue header/sidebar composition; supporting pages share the outer navigation.

## Completed checks

- Frontend: 270 passing tests across 59 files. Includes the retained workflow assertions with V2 labels/tool-panel selectors, plus persistent-navigation and focused-Add regression checks. Formatting, ESLint, TypeScript and production build passed. The final check log is `evidence/frontend-check-final.log`.
- Native: 128 passing release-profile Rust tests. Includes storage isolation, a real Windows junction refusal, backup corruption/merge/replacement recovery, imported media ownership, linked-folder preservation, Notes/Feedback revisions, tags, crops and Studio actions. `evidence/rust-tests.log` contains the results; `cargo fmt --check` also passed.
- Native release UI: nine passing scenario groups in `evidence/verification/native-results.json`; real Windows Tauri executable, native SQLite and IPC. Covered startup and bundled demo assets; focus and no-result search; Add form persistence; image copying; collection membership; move/Undo/Redo; Boards/Notes/Feedback/Studio records; cross-page navigation; verified backup export/inspection, idempotent merge, delete safety and Replace; compact layout, collapsed rail and dark appearance; normal close and full process restart.
- Screenshots at 1520×940 and 1180×720 were generated and visually inspected. Evidence is in `evidence/verification`. Whole-roster fit intentionally reduces portrait/name size; the existing zoom controls provide detailed browsing.

## Isolated release verification

The verification executable is `evidence/verification/organisation-v2-verification.exe`. It was built using `.tools/tauri.verification.conf.json`, which fixes all Tauri application storage and the browser profile to `test-data/native-v2/com.local.organisation.v2`. This configuration uses the installed Tauri schema's `appDirectoriesOverride`; it is not the configuration used by the final production build. The release profile, native behavior, frontend and source modules otherwise share the implementation.

Verification copied one bundled portrait to `test-data/native-v2/disposable originals` and generated a linked directory with spaces and Unicode. Its image and sentinel hashes stayed unchanged after import, card deletion and backup replacement. Failed attempts left only disposable fixture records. The final pass uses unique names/IDs and relative record counts so rerunning does not depend on deleting retained evidence.

## Retained failures and limits

The initial frontend run found expected old selectors and led to restoring the preference-save barrier on the new Settings link; the complete subsequent suite passed. Native harness attempts corrected Windows canonical path-prefix comparison and a Studio action status message incorrectly used as a project ID. Their logs remain under `evidence/native-verification-*-attempt.log`.

A forced full WebView reload in the harness led to a native callback/close failure. The exact owned disposable process was stopped after both normal close and native destroy failed. Replacing that reload with ordinary process close/reopen passed repeatedly. This inherited reload path is retained as a limitation; no normal-close failure was hidden by terminating a process in the successful run.

OS picker transport, physical clipboard transport, Explorer dispatch, actual installer installation/uninstallation, physical drive disconnects, exhaustive manual acceptance tests and a sustained stress campaign were not performed. The build remains unsigned. Vite reports the inherited large-chunk and ineffective dynamic-import warnings; these are nonblocking.

## Preservation and delivery

`evidence/v1-before.json` records 627 original project-file hashes before implementation. `evidence/v1-storage-before.json` records 641 original application-data hashes before GUI verification, excluding browser caches. The final comparison is written to `evidence/v1-preservation.json` and must pass before delivery. These hashes verify recorded files; they do not claim a forensic audit of every unrelated file on the computer.

Production build results, actual artifact hashes, identity and ordinary V2 storage smoke results are recorded separately in `evidence/delivery.json` and `evidence/production-smoke.json`. The production executable uses `src-tauri/tauri.conf.json` with the distinct V2 identity and no verification-directory override.

The final production smoke passed against the actual root executable: exactly the 100 bundled demonstration portraits, zero verification collections, zero Notes, all thumbnails in the resolved V2 directory, actual V2 WebView profile, zero page errors, and normal application close. The first production assertion assumed the logical `%LOCALAPPDATA%` path; Windows's packaged Codex launch virtualized it into `C:\Users\OGA\AppData\Local\Packages\OpenAI.Codex_2p2nqsd0c76g0\LocalCache\Local\com.local.organisation.v2`. The harness was corrected to compare the canonical database directory. It resumed only its own identified, sample-only first-launch library; the failed assertion and normal close remain recorded. Explorer launches can use ordinary AppData, so this launch-context distinction is documented in README.

Both `ORGANISATION V2.exe` and `ORGANISATION V2 Setup.exe` were generated and copied to the workspace root. NSIS packaging succeeded. Installer execution is not claimed. Native test windows were confirmed closed. The final V1 comparison passed for all 627 recorded project files and all 641 recorded application-data files, with zero changes.
