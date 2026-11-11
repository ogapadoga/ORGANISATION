# Architectural cleanup â€” 2 November 2026

## Purpose and checkpoint

Incremental internal refactoring of ORGANISATION, preserving its workflows and appearance. The repository contains retained verification material; generated trees, test-data, historical checkpoints, executables and donor applications are not source-cleanup targets.

The verified baseline is `checkpoints/architecture-refactor-20261102/`: 758 current files in `working-source.zip` match its SHA-256 manifest. Existing edits, deletions, tracked patch/status and Git history are retained there. `evidence/architecture-refactor-20261102/continuation-source.zip` additionally preserves the partially completed cleanup before continuation. A concurrent refactor in another chat was writing this checkout; coordination stopped those writes, and the final source was tested and fingerprinted after convergence. No prior delivery manifest was rewritten.

## Ownership and dependency flow

| Layer | Responsibility and entry points |
| --- | --- |
| Bootstrap | `src/main.tsx` mounts React; `src-tauri/src/main.rs` calls `lib.rs`. Native `--build-identity` remains before storage, library locking, demo/seed and WebView setup. |
| App composition | `App.tsx` connects feature contexts, gallery and existing dialogs. `src/app/useAppNavigation.ts`, `useImageImport.ts`, `useViewMenu.ts` own page transitions, reviewed image selection/drop requests and protected context-menu input. |
| Feature presentation | `components/` and `features/` retain existing controls/styles. `PortraitActionsMenu` renders the card actions; `useZenMode` owns fullscreen acknowledgment and keyboard priority; `useAutomaticBackup` owns schedule/timers/in-flight suppression. |
| Application state | `useCatalogue` owns catalogue snapshots and optimistic revisions; `SettingsWriter` serializes and retains unacknowledged preferences. Notes and Feedback retain their revision-aware recovery protocols. Camera, selection and editing remain local hooks/context. |
| Accepted background work | `workspace/pending.ts` owns the shared close barrier; `runWorkspaceTask` pairs registration and release across success, rejection and synchronous setup failure. Caller-specific busy/error/cancellation policies remain with features. |
| IPC services | Feature services encode typed native commands. React does not issue SQL or shell commands. No new framework, remote service or model integration was introduced. |
| Native commands/state | `lib.rs` registers commands. `AppState` owns `Mutex<Result<Repository>>`, root and crop drafts; failed recovery stays failed. Blocking workers own disk/image work; the existing library lifetime lock and operation barrier protect replacement and imports. |
| Persistence policy | `repository.rs` owns connection/migrations/transactions; `repository/settings.rs` owns the exact approved preference types, ranges and nested collection-view policy. Tests moved to `repository_tests.rs` retain the original cases. |
| Backup service | `backups.rs` owns snapshot/restore dispatch, file ownership and command boundaries; `backups/archive.rs` owns bounded ORGANISATIONBK1 parsing/verification, `portable_database.rs` owns portable SQLite/media transformations, `merge.rs` owns additive transactional merge phases, and `tests.rs` holds integration regressions. Durable Replace and laptop arrangement transfer keep their separate safety protocols. |
| Build/configuration | Pinned npm/TypeScript/Vite frontend; Cargo/Tauri native resource bundling and source fingerprint. Desktop, laptop and stress gates remain independent. `organisation-refactored` is an additional explicitly named binary target sharing the entry point. |

## Changes and safety corrections

App composition fell from 1,740 to 1,390 physical lines. The native backup coordinator fell from 1,435 to 606; repository storage fell from 911 to 395 after separating policy and tests. These are responsibility boundaries, not a claim that total source shrank: readable merge phases and regression coverage add lines.

The backup parser and portable transformations preserve validation, magic/version, limits and path mapping. Eleven extracted function bodies were independently compared with the checkpoint ignoring whitespace. Merge retains its SQL ordering, one transaction, existing-record precedence and copied-media rollback. A regression injects a late insertion failure, proves rows and newly copied media roll back, then retries while preserving pre-existing record/photo bytes.

Preference validation retains every approved key, type, boundary and error message. The transaction still checks category identity/count and applies writes in the same order, so invalid later values roll back preceding category edits. Reused colour validation removes duplicated predicates; nested view policy has named pure functions.

A confirmed settings failure bug was corrected: the previous writer discarded a failed batch and resolved its flush, allowing a close/navigation prerequisite to succeed. The writer now retains failed keys/categories, overlays newer edits per key, reports the failure, and rejects explicit flush. Retrying without another edit persists the retained work. Background/pagehide/scrub flushes consume already-reported errors or send them to the existing notice surface; native close and navigation continue to wait and refuse to proceed on failure. This is the intended correction to broken behavior, not a new workflow.

Automatic backups now join the close barrier from the prerequisite preference flush through the actual native backup. This fixes a lifetime gap in which close could miss an accepted operation before its native call began. The shared `runWorkspaceTask` helper also removes repeated registration/finally wrappers in backup, Director export/service and clipboard installation while keeping each caller's error and cleanup policy.

## Audit decisions

- All runtime dependencies and font packages have consumers; package versions and lockfiles remain unchanged. No unproven dead-code or dependency removal was performed. Imports left obsolete by extractions were removed.
- A static relative-import scan found no cycles across 220 TypeScript modules at audit time; this is not a formal proof of every dynamic dependency.
- Existing bounded, typed, fixed-code diagnostics logging remains nonblocking, local and privacy filtered. No new free-text logging, telemetry or persisted activity history was added. Native callers retain contextual errors and user-visible retry paths.
- Shared workspace task tracking and the process-wide library operation barrier have deliberate ownership; replacing them with per-component state would weaken shutdown/restore safety.
- User folder operations still use a fixed Windows API with a path argument. Archive/path validation, app-owned deletion checks, migrations, schema 7, arrangement transfer, bounded image intake and durable recovery are unchanged.
- Existing virtualization, bounded scans, worker semaphores and image limits were retained. No performance benchmark, memory-leak improvement or latency speedup is claimed.
- Historical evidence, source archives and data folders remain in place. Cleaning the source tree does not justify deleting recovery material.

## Actual verification

`npm run check` passes ordinarily: Prettier, ESLint, TypeScript, **268 tests / 59 application files**, **13 separate Node harness tests**, and production frontend build. All **52 baseline test files** remain discovered; no historical test copies appear. No assertions/timeouts were weakened; the settings failure expectation now requires rejection. Focused lifecycle checks also passed 37 tests across seven files.

Native: **126 desktop tests**, **123 laptop-feature tests**, Rust formatting and strict all-target desktop/stress Clippy passed. The final laptop binary target was also compilation checked. Coverage includes restore failure/recovery, retained-work startup, library exclusion, media preservation, archive corruption/migration/roundtrip, arrangement transfer, bounded intake, Notes revision persistence and new settings/merge regressions.

`scripts/native-refactor.mjs` launched only the separate debug/custom-protocol fixture with explicitly isolated catalogue AND WebView directories under `test-data/architecture-refactor-native-20261102`. Actual process arguments confirmed the profile. Real native storage/IPC verified settings through navigation, manual backup through the UI, export/inspection, idempotent Merge, Replace restoring records/settings, Focus/All/search, normal close/reopen persistence and failed-catalogue diagnostics with retained bytes unchanged. The gallery, settings and recovery screenshots were inspected. Every owned fixture process closed normally; final exact-path app/profile process audit is empty.

Only `plugin:dialog|save` response transport was mocked for diagnostics cancellation/destination tests. Native identity, health, JSON construction, exclusive file creation, writing and flush were real. Archive export/inspect/Merge/Replace were invoked through actual native IPC, while manual backup creation used its UI button. Storage-failure tests in the frontend use mocked rejecting saves; native transaction failures use isolated real SQLite/filesystem fixtures. Do not confuse these with physical disk exhaustion or power loss.

One verification-fixture error is retained: `list_backups` intentionally returns `not checked` metadata, so its result cannot assert verified integrity. The corrected fixture explicitly calls `verify_managed_backup`; product behavior was not changed. The initial partial backup extraction compilation error was fixed by making one archive field visible only to its parent module. Initial logs remain alongside successful results.

## Delivery and limits

The separate optimized desktop binary is `ORGANISATION - refactored.exe`; `delivery.json` records its actual identity, path, size and SHA-256. The storage-free query leaves the designated catalogue, AppData and WebView probe root absent. An independent enumerator reproduced all **505** manifest entries and the embedded fingerprint. The debug GUI used the same source/frontend fingerprint; build profile/features and fixture WebView configuration differ explicitly. The optimized GUI was not launched against live storage.

The final portable executable and production frontend build pass. Installer generation/install/uninstall, physical OS clipboard/dialog transport, abrupt process/power loss, another PC and a renewed endurance campaign were not exercised. No full acceptance-checklist or 48-hour qualification is claimed. Existing Vite dynamic-import and >500 kB chunk advisories remain; Cargo reports the informational shared-entry-point target warning.

App composition and several focused editors remain large. Further slicing should follow independently testable ownership, not generic prop bags. Large backup merge SQL remains explicit for safety review. Broad code splitting, global error-domain conversion and whole-application state-framework changes were deliberately deferred because this cleanup supplies no evidence that those migrations would preserve behavior better.

The original campaign remains STOPPED. All 68 pinned executable/harness/manifest hashes and four campaign state records match; 41 prior diagnostics delivery/evidence files match. Their results identify their historical build, not this executable. Machine summary: `evidence/architecture-refactor.json`; detailed logs/manifests/screenshots: `evidence/architecture-refactor-20261102/`.
