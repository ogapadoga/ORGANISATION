# Workflow reliability audit — second pass, 2026-11-06

Status: completed and delivered as 0.3.29. Four confirmed issue groups fixed. All required checks and the selected native suites passed; evidence and limits follow. V1 and live linked folders are excluded. This pass builds on, and does not relabel, the 0.3.28 audit.

## Baseline and boundaries

Read root AGENTS.md, README.md, scripts/README-V2.md, and the first workflow audit. This checkout has no Git metadata; preserve selective before-images for changed sources and review a no-index diff. `npm run check` passed before edits: 68 files / 322 tests, formatting, ESLint, TypeScript and Vite. Evidence: `evidence/verification/workflow-pass2-baseline.log`. Existing warnings concern bundle size and the Notes dynamic import.

The app uses React state, typed Tauri IPC, Rust services, serialized SQLite transactions/history, owned-media staging, and close barriers. All native tests use disposable V2 storage. Development/build/test commands remain those documented in README and scripts/README-V2.

## Workflow checklist and contracts

| Workflow | Commitment / ordering / recovery contract | This pass |
| --- | --- | --- |
| Spreadsheet preview/apply | Preview captures stable IDs and reviewed values; native transaction rejects stale targets, commits all rows or none; successful commit is acknowledged despite failed reload; Undo reflects committed effects | Checked in mocked UI tests, real SQLite tests and native UI, including conflict recovery and Undo/Redo |
| Linked folder open/relink, portrait and Board | Open targets stable ID; relink compares previous path and writes only the link; failure recovery must not open an obsolete record | Checked with deferred service tests and real missing-folder failures delivered after edit/delete |
| Catalogue and Studio refresh | Newest requested read owns state; obsolete success/error must not replace newer UI | Checked with deferred read failures, newer successes, recovery and independent mutation errors |
| Inbox scan / commit | Explicit scan and per-entry results; original sources untouched; stable IDs and native validation on retry | UI/native code inspected; existing intake tests rerun with the Rust suite; no new intake UI fault injection |
| Crop / album / photo installation | Draft ownership and stable target; pending operations block close; commits participate in barriers | Lifecycle/commit paths inspected; existing tests rerun; no new crop/album failure injection |
| Viewer selection/delete/paste/navigation | Stable paths/generations, confirmed native outcomes, recoverable partial failure | Existing unit suite plus 27 native viewer and 8 native recycle checks passed |
| Settings / Notes / history / backup | Queued writes, close barriers, transaction/history and restore boundaries | Existing contracts inspected; regression suite and 9-group native catalogue/backup/restart suite passed |

## Issue ledger

| ID | Status / severity | Evidence and next check |
| --- | --- | --- |
| P2-01 | Fixed / high | CSV validated only the old name while replacing notes, category, folder, tags and mapped custom fields. A same-name metadata edit was overwritten. A pre-fix SQLite test failed at the stale-write assertion. Preview now sends the reviewed metadata; native validation compares it inside the same transaction before writes. Any conflict rolls back every row and history effect. Failed Apply reloads the catalogue under the existing operation/close barrier, so Preview again recovers in place. |
| P2-02 | Fixed / high | Actual folder-open failure reloaded then passed the invocation-time record into an editor. Boards additionally captured an old items array. Two pre-fix tests showed old metadata and a deleted target being opened. Recovery now resolves the stable ID from the accepted reload result; obsolete reads return no record. Generic Board typing preserves its title. A newer open or unmount invalidates the old fallback. Read failure/deletion produces feedback instead of an old editor. |
| P2-03 | Fixed / medium | Catalogue/Studio guarded old successful reads but not old failures. Held initial failures overwrote error state after a newer success; both pre-fix tests failed. Read success/error ownership is now enforced together. Studio keeps read failures separate from mutation failures so a background read cannot hide a rejected write. |
| P2-04 | Fixed / medium | Spreadsheet mapping, destination and Preview remained editable while Apply waited; old completion unconditionally cleared the form. The pre-fix component test failed because these controls remained enabled. Apply now reserves synchronously and holds the reviewed batch stable through completion; failure retains its exact IDs/values for retry. |

## Changes and regression evidence

Production changes are confined to:

- `src/features/power/SpreadsheetPanel.tsx`, `types.ts`, `usePower.ts`: reviewed metadata in typed IPC, exclusive Apply state, in-place recovery and owned read errors.
- `src-tauri/src/power.rs`: transaction-level metadata comparison, including only custom fields this batch will overwrite. CSV file format and stored database schema are unchanged.
- `src/state/useFolderActions.ts`, `useCatalogue.ts`, `src/features/boards/BoardsPage.tsx`: fresh identity resolution and obsolete-read/error protection.
- Matching tests in `src/state/useFolderActions.test.ts`, `useCatalogue.test.ts`, `src/features/power/usePower.test.ts`, `PowerControls.test.tsx`, and `src-tauri/src/power/tests.rs`.
- Release version files and the native harness version assertion; no dependency upgrades. `evidence/verification/pass2-source.diff` records the selective production diff against saved before-images.

`pass2-before-tests.json` records five failing assertions: two folder cases, two obsolete-error cases and spreadsheet controls. The same behavioral assertions passed afterward. `pass2-after-tests.json` records all 23 focused tests passing, including recovery, duplicate Apply, unmount/newer open and preserving unrelated write-error feedback.

`pass2-rust-before.log` records the real SQLite stale-write failure. The post-fix fixture adds the new typed preview metadata while retaining the same rejection/rollback assertions. An initially misspelled history-table assertion and Rust closure type annotation were corrected; neither was the recorded pre-fix failure. Additional native tests cover category/folder/tag/mapped-field conflicts, no state changes on rejection, re-preview, successful commit and Undo. No failure assertion was relaxed.

## Verification

Run from `C:\Codex\ORGANISATION-V2`:

| Command / scenario | Result and evidence |
| --- | --- |
| `npm run check` before edits | 68 files / 322 tests passed, plus formatting, lint, TypeScript and frontend build; `workflow-pass2-baseline.log` |
| `npx vitest run src/state/useFolderActions.test.ts src/state/useCatalogue.test.ts src/features/power/usePower.test.ts src/features/power/PowerControls.test.tsx --reporter=json --outputFile=evidence/verification/pass2-after-tests.json` | 23 passed; mocked services, real React transitions, deferred promises |
| `npm run check` after fixes | 68 files / 331 tests passed, plus formatting, ESLint, TypeScript and Vite; `pass2-project-check.log` |
| `npm run test:rust` | 149 passed; `pass2-rust-all.log`; real temporary SQLite/filesystem tests, including rollback/history |
| `npx tauri build --config .tools/tauri.verification.conf.json --no-bundle` | Isolated release executable built; startup folder override points into disposable image fixtures; `pass2-native-build.log` |
| `node .tools/verify-workflow-pass2.mjs` | Six real Windows checks passed; `pass2-native.json` and `pass2-native.log` |
| `npm run test:native` | 9 groups passed, covering catalogue/media/tag/history/Boards/Notes/Feedback/Studio/backup/restart; result in `native-results.json` and `pass2-native-catalogue.log` |
| `node .tools/verify-image-viewer.mjs` | 27 checks passed, including selection/navigation, folder history, fullscreen and PSD; `evidence/image-viewer/native-verification.json` and `pass2-native-viewer.log` |
| `node .tools/verify-viewer-delete.mjs` | 8 checks passed for actual disposable JPG/PSD Recycle Bin operations and hash-verified restoration; `evidence/viewer-delete/native-verification.json` and `pass2-native-delete.log` |
| `npm run build:desktop` | Production executable/NSIS build passed; `pass2-desktop-build.log`; delivery validates all build-input and executable hashes |

All log filenames above are under `evidence/verification` unless another directory is explicit. Before/after source manifests are retained as `pass2-native-inputs.sha256` and `pass2-production-inputs.sha256`. The isolated and production executables have distinct configuration/build identities; the delivery helper checks every recorded input against current source. The production app is not launched against a live library for testing.

The six new native checks use real UI, Tauri commands, SQLite, Undo/Redo, backup restore and normal close. The harness holds real IPC responses at explicit gates. It creates real missing-folder failures; it does not fake the failed-open outcome. It verifies both visible editors and authoritative records. No arbitrary sleeps create the race ordering or fix app behavior. Polling is only for readiness and observable completion.

The first new native run passed the three spreadsheet scenarios, then a Notes label locator failed even though the accessibility snapshot showed the correct newer value. The selector now targets the accessible textbox; the same value assertion and complete six-check run pass. That harness failure is retained in `pass2-native-selector-failure.json`/`.log`. Initial required-check formatting/lint diagnostics were fixed and retained separately. No application baseline failure or failing test was waived. Existing nonblocking Vite bundle-size and dynamic-import warnings remain.

## Coverage and limits

The workflow table above is the audit checklist. New adversarial coverage is concentrated on spreadsheet preview/Apply/conflict/retry/history, actual failed folder opens with edited/deleted targets, and out-of-order refresh failures. Catalogue/Boards share the repaired folder hook; the native edit/delete scenario uses Boards, while portrait cases have deterministic hook tests. Obsolete catalogue/Studio errors have mocked tests, not a new native failure injection.

Inbox scanning/partial-commit behavior, photo installation and crop ownership were inspected through UI/native code and existing tests. Existing viewer and catalogue integration suites are rerun, but this does not establish every cancellation or partial-failure permutation. No new forced read-failure integration was added for every crop/album editor, every named-link picker, all appearance editors, or every project-membership combination. Picker overlap that depends on bypassing the modal Windows picker was not established as a reachable defect and did not justify a speculative redesign.

Real Windows picker transport, physical clipboard transfers, Explorer dispatch, network-drive outages, power loss, lost IPC acknowledgements after commit, and prolonged stress remain untested in this pass. The installer is built, not installed over user data. No user-linked folder or V1 application is modified. Native destructive operations use disposable V2 fixtures; the fixture backup is restored and its sentinel hash checked.

No confirmed issue in this ledger remains unfixed. This bounded audit is not a claim that the application is bug-free or that every race has been eliminated. Final artifact paths, hashes and completed integration counts are in `evidence/verification/pass2-delivery.json`.

## Delivered release

`ORGANISATION V2.exe` and `ORGANISATION V2 0.3.29.exe` are identical current application binaries (SHA-256 `9A3EC45856F475D207918A61840251658ACEBD51A11536DA0EE8A63019B5E8F1`). `ORGANISATION V2 Setup.exe` is the current installer. Both root launchers target 0.3.29. The existing Image Viewer Open-with registration targets that version; Windows UserChoice values were checked unchanged.

Under the user's existing cleanup authorization, the superseded 0.3.28 application and installer were moved to Windows Recycle Bin (2 files, 25.2 MiB). Both recycled files were found with their original SHA-256 values; current release hashes were checked afterward. See `pass2-old-release-cleanup.json` and `pass2-recycle-verification.json`. V1, source files, user media and application databases were not removed.
