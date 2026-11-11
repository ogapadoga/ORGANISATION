# Workflow reliability audit — 6 November 2026

This audit targets ORGANISATION V2 in `C:\Codex\ORGANISATION-V2`. V1 at `C:\Codex\ORGANISATION` was not modified or executed. Native verification used the separate, marked library under `test-data/native-v2`, generated records, and disposable media/folders. No linked user folder was modified.

## Contracts and workflow map

The current implementation is an offline Tauri/React/Rust/SQLite application. The root `AGENTS.md`, package commands, `scripts/README-V2.md`, typed services, and existing transaction/history tests were used as the current contracts. Historical V1 documentation is not an implementation specification.

| Workflow | State and asynchronous boundaries examined |
| --- | --- |
| Catalogue, preferences, navigation | `useCatalogue` loads snapshots with request/revision guards; `SettingsWriter` flushes pending settings; navigation waits for persistence and commits only the current navigation request. Mutations commit in native transactions, followed by UI reloads. |
| Portrait and Board editors | Local drafts, folder/cover pickers, thumbnail crop ownership, tag creation, native save, refresh, dialog close, and the application close barrier. |
| Folder linking and opening | Picker selection, captured card ID/previous link, native link/open/refresh commands, catalogue/Board refresh, cancellation and errors. |
| Boards | Independent item list, first load, photo-triggered refresh, save/delete/reorder refreshes, selection and hidden-page lifetime. |
| Studio | Separate PowerData snapshot, guarded operation runner, project creation and other native mutations, refresh of both Studio and catalogue state. |
| Tags | Immediate tag creation versus later membership commit, parent editor coordination, repeated clicks and post-commit refresh failures. |
| Backups | Listing, picking, inspection, preview target, export/create/delete, restore acknowledgement, refresh, safety copy and cancellation. |
| Notes and profiles | Existing revision-aware draft acknowledgement, recovery cleanup, close refusal/retry, and profile editor identity. These protections were retained. |
| Image Viewer | Separate folder generations, selection, navigation/history, folder tree, thumbnails, fullscreen/PSD, clipboard command guards, delete/recycle and refresh. Existing viewer fixes were regression-tested. |

## Confirmed defects and fixes

### Relinking could overwrite newer metadata

`useFolderActions.relink` awaited an OS picker and then passed the entire captured Portrait to `storage.save`. A name, note, tag, or Board title changed during the picker could be overwritten by the old object. It also admitted multiple picker requests before earlier ones finished.

The hook now uses the existing native `link_folder` command. Its atomic update changes only the link and checks that the previous link still matches; a removed card or changed link is rejected. `folders` and `boardFolders` provide correctly typed portrait/Board entry points. A synchronous reservation prevents overlapping pickers and reports that the current operation must finish. Cancellation and failure release it. Once linking commits, folder-status refresh and list reload are each attempted, with explicit post-commit feedback.

Evidence: the initial hook regression showed a whole-record save containing old metadata and two picker calls. The fixed tests pass. The native test delayed a Board picker, changed its name/notes/title in SQLite, completed the relink, and verified that all newer fields survived. A stale previous-link request was rejected and the disposable linked-folder sentinel hash remained unchanged.

Affected files: `src/state/useFolderActions.ts`, `src/services/folders.ts`, `src/features/boards/BoardsPage.tsx`.

### Completed writes could be reported as failed operations

Catalogue, Board, and Studio runners included the mutation and following read in one failure branch. A committed write followed by a failed reload returned failure to the caller. Create forms could remain ready to repeat the create; deletion confirmations could remain open after deletion had already committed. Studio also silently returned false for an overlapping action because its busy rejection occurred before setting visible error state.

The runners now distinguish mutation failure from refresh failure, acknowledge committed work, show an explicit completed-but-refresh-failed message, and retain the close barrier through refresh. Studio attempts both dependent reads even if one fails, preserves the native operation result, and reports its busy rejection. Existing PortraitDialog committed-state/retry-refresh protection was retained and verified. Tag assignment now has the same commit acknowledgement and refresh-only retry behavior.

Evidence: controlled rejected reads failed the old catalogue and Studio success assertions; overlapping Studio work produced an empty error. Fixed unit tests pass. In the actual app, a failed portrait reload left a Retry refresh action and exactly one database record/native save. A Studio project remained present exactly once and its create form closed after an injected refresh failure.

Affected files: `src/state/useCatalogue.ts`, `src/features/power/usePower.ts`, `src/features/boards/BoardsPage.tsx`, `src/features/tags/TagAssignment.tsx`. Related retained editor protection: `src/components/PortraitDialog.tsx`.

### An old Board list could replace newer data

Boards assigned every `boards.load()` response directly to the item list. Unlike the catalogue, it had no request ordering guard. An earlier read delivered after a save-triggered read could hide the saved item or restore stale metadata.

Boards now applies only the latest request's result and does not display a superseded request's error.

Evidence: the native test captured the initial real Board response, saved a new Board through the UI, allowed the newer refresh to finish, then released the old response. The new Board remained visible and present in SQLite. A controlled-promise component test covers the same ordering. The pre-fix evidence is the unconditional assignment in the inspected source; this case was not recorded as a failing-before unit run.

Affected file: `src/features/boards/BoardsPage.tsx`.

### Pending tag creation could be omitted from a save

TagPicker had a local busy state, but its parent could still Apply tags or Save portrait while creation was running. The portrait callback also spread an old form object after the awaited creation, potentially replacing newer text. Tag creation refreshed before acknowledging the created ID, so a failed read lost the selection and offered another create attempt.

TagPicker now exposes its pending state to both parents, uses a synchronous request guard and the close barrier, records the created ID immediately, and offers a refresh-only retry after a failed read. Apply/Save and dialog close wait for creation. Portrait tag changes merge into the current form instead of a captured form. Completed membership assignments likewise retry only their refresh.

Evidence: the old implementation left Apply enabled during a held create and did not select the committed ID after a read failure. Both regressions now pass, together with assignment retry and parent-form tests. The native test held a real `save_tag` response, changed the portrait name, verified Save was disabled, released the response, and confirmed the newer name and tag membership in SQLite.

Affected files: `src/features/tags/TagAssignment.tsx`, `src/components/PortraitDialog.tsx`.

### Opening a folder successfully could still open an old editor

Folder open and the following reload shared a catch block. A successful Explorer dispatch followed by a read error took the same fallback as an unsuccessful open, including `edit(p)` using the captured card.

Opening and refreshing now have separate error branches. A post-open read failure reports that the folder opened but refresh failed, without opening an old editor. The existing fallback for an actual folder-open failure is retained.

Evidence: the controlled hook test failed before the fix because the editor callback ran after a successful open. It now passes. OS Explorer launch was mocked for this test; a real Explorer dispatch was not performed.

Affected file: `src/state/useFolderActions.ts`.

## Other protections preserved and verified

The working tree contained fixes for exclusive backup actions (including pickers), error reporting for export/import, refreshing backup lists in request order, flushing pending work before Create backup, and committed PortraitDialog saves. These were preserved rather than replaced. Their regression tests passed, and real backup preview/picker cancellation were exercised with controlled IPC transport. New backup changes are not claimed solely on the basis of tests that were already passing when recorded.

ProfileFields already keeps an edit revision so acknowledgement of an earlier save cannot clear newer typing. The profile is keyed by portrait ID. The proposed wrong-project membership scenario was not reproduced: its modal prevents normal access to the project selector behind it. These findings did not justify additional product edits.

## Verification and evidence

Final `npm run check`: **68 test files, 322 tests passed**, plus formatting, lint, TypeScript and production frontend build. Production application code was unchanged during the final test-harness synchronization adjustments; the native integration runs exercised the same frontend payload. The release is **0.3.28**.

Delivered files are `ORGANISATION V2.exe`, `ORGANISATION V2 0.3.28.exe`, and `ORGANISATION V2 Setup.exe` at the workspace root. Both command launchers target 0.3.28. The two application executables have matching SHA-256 `F467C94DE4B630A2266707BE7D23603B40384E52342417E8C23DD43DE68DF849`. Every current production build-input hash was verified before delivery. The isolated integration executable has a distinct build identity/configuration, retained in its test report; the two binaries are not claimed to be byte-identical. Delivery details are in `evidence/verification/workflow-delivery.json`. The existing Image Viewer Open-with registration now targets the versioned 0.3.28 executable, with Windows UserChoice values checked unchanged.

Build/run commands: `npm run dev` for the frontend, `npm run tauri -- dev` for normal native development, `npm run check`, `npm run test:rust`, `npm run build:desktop`, and `npm run test:native`. The native harness uses `evidence/verification/organisation-v2-verification.exe`, built with `.tools/tauri.verification.conf.json`; normal development/storage was not used for destructive tests.

- `evidence/verification/workflow-races-before.json`: initial controlled-promise regression results. One PortraitDialog failure was a test button-label mismatch, corrected to the existing “Retry refresh”; it is not evidence of an application defect. Already-passing cases are not described as failing-before evidence.
- `evidence/verification/workflow-additional-before.json`: tag creation/selection and successful-open/failed-refresh reproductions.
- `evidence/verification/workflow-races-after.json`: all 25 focused tests passed. These use mocked service boundaries and real React state transitions.
- `evidence/verification/workflow-native.json`: seven real Windows app checks passed. `.tools/verify-workflow-races.mjs` holds native response delivery and injects specific read failures/picker results. UI rendering, database writes, restores and normal app close are real; OS picker transport and injected failures are simulated. The test restores its disposable catalogue afterward.
- `evidence/verification/native-results.json`: existing catalogue integration suite, including real SQLite, owned media, tags, atomic move/Undo/Redo, Boards/Notes/Feedback/Studio persistence, navigation, backup export/merge/replace, layout and restart.
- `evidence/image-viewer/native-verification.json`: 27 checks passed, including thumbnail selection, navigation/history, keyboard cycling, folder previews, fullscreen controls, malformed files, and PSD raw/RLE/ZIP/composite/embedded-preview cases.
- `evidence/viewer-delete/native-verification.json`: eight checks passed. Disposable JPG/PSD files were recycled and restored with matching SHA-256 hashes. Changed-file rejection and app-owned-media protection were tested.
- Rust library tests: 147 passed, including atomic rollback, restore recovery, library locking, stale links, media ownership and viewer decoding.
- Full frontend verification: the first run passed all 320 tests. After two further regression tests were added, a loaded run exposed three App-test timeouts and a Notes test clicking a loading-disabled control. Notes now waits for the enabled control; the repeated category-navigation test queries the relevant controls within their actual regions rather than repeatedly traversing all portraits. `vite.config.ts` bounds jsdom concurrency to four workers; every test and its original timeout are retained. A subsequent viewer decode test also needed explicit native-fullscreen completion before its zoom input and an observable wait for the decoded source; it now additionally asserts the zoom transform. All 23 viewer unit tests passed (`viewer-tests-final.json`). The final check result is recorded in `evidence/verification/project-check.log`; failed runs are retained as `project-check-initial.log`, `project-check-unbounded.log`, and `project-check-before-viewer-sync.log`, with a diagnostic rerun in `workflow-suite-recheck.json`.

No application fix uses a sleep to resolve a race. Regression orderings use explicitly held promises or IPC responses. Test harness polling is limited to readiness/condition checks and owned-process startup/close.

## Limits

This was a bounded audit, not proof that the app is bug-free. Real OS clipboard contents were not changed, so successful clipboard transfer remains covered by mocked workflow tests and native stale-request rejection rather than a live copy/paste round trip. Actual Windows picker interaction and Explorer dispatch were not automated. Network-drive outages, physical drive removal, arbitrary external edits, multi-process user editing and long-duration stress were not exhaustively exercised. Existing Rust tests simulate interruption/rollback with disposable storage; this audit did not interrupt a user's live application or perform real power-loss testing. The production installer is built but not installed over the user's library as a test.

Remaining broad areas without new end-to-end fault injection include every CSV/intake/photo-installation variant, all theme/appearance editors, and all project membership/rating combinations. Existing checks for those areas were run where part of the standard suite. Unreproduced hypotheses were not silently promoted to confirmed bugs.
