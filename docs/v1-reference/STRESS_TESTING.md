# ORGANISATION — permanent 48-hour stress system

This system drives the real Windows Tauri/WebView2 application with React, TypeScript and SQLite. It is not a browser imitation of the app. The optimized `stress-test` Cargo feature supplies identity/isolation, development-fixture initialization and an OS folder-dispatch capture boundary; the ordinary app's UI, native validation and data operations are used. The normal desktop EXE and live catalogue are never the test target.

## Start, inspect, stop and report

From the project directory:

```powershell
npm run stress:start
npm run stress:status
npm run stress:stop
npm run stress:report
```

The first command checks the frontend and Rust tests, builds the optimized stress edition and starts a detached local Node supervisor. The supervisor starts its own controller and writes directly to files. It does not depend on a conversation, terminal PTY, tool wait, cloud service or Codex API remaining connected. A separate process makes a temporary Windows system-awake request while the controller is healthy; it allows the display to turn off, changes no permanent power plan and releases on stop/failure. User-requested sleep/shutdown can still interrupt the run and cannot count toward qualification. Automatic Codex investigation/fixes additionally require the local app/scheduled follow-up to be available; the test itself can run independently.

For a short qualification: `powershell.exe -NoProfile -File scripts/start_stress_test.ps1 -PilotSeconds 90`. If a verified stress binary already exists, add `-SkipBuild`. Use `-Hours 48` for the full campaign. Every run gets a new directory. A global exclusive controller lock prevents two framework controllers from driving the UI. Never remove a live lock to start a second driver.

`stop_stress_test.ps1` writes the run's STOP request. The controller finishes or times out the current bounded workload cycle, closes only its own app, checks the database and preserves evidence. A native regression has a five-minute watchdog; a structured phase has a two-minute watchdog. Confirm terminal STOPPED in status; a stop request by itself is not proof of shutdown.

After inspecting a stopped/failed run, `start_stress_test.ps1 -SkipBuild -ResumeRun <absolute-run-directory>` resumes the same immutable binary and saved counters. A planned pause or failure remains recorded. It cannot yield an uninterrupted 48-hour PASS. A repaired application build must start a fresh campaign, with a new hash and full qualifying duration. Do not replace a running run's binary.

## Data and process safety

- All mutable fixtures are beneath `test-data/stress-48h/<run>/`. The native edition refuses the ordinary application identity, a missing explicit absolute data root, or a missing/invalid disposable-catalogue marker. Original sources and the previous normal EXE were checkpointed before the product repair.
- The launcher verifies Windows executable product metadata before launch. The driver checks the stress window identity over the native bridge and verifies the seeded SQLite IDs before mutations. A main run uses 1,000 generated portraits, local synthetic images and linked-folder sentinel files. Native regression suites use separate disposable roots, and may read bundled demo assets without changing them.
- The image-paste feed replaces only the test webview's clipboard-image IPC request with validated synthetic image bytes. Ctrl+V, duplicate key bursts, the real native importer, image processing, canvas crop/export, commit and release still execute. Windows clipboard transport is intentionally not repeatedly overwritten. Real OS clipboard interoperability is a separate qualification limit.
- Only framework-owned process handles are force-terminated. Recovery/watchdog cleanup additionally checks the exact per-run executable, creation time and recorded parent identity when available. No broad process-name kill, external file deletion, linked personal-folder mutation, registry/power change or forced Windows reboot is used.
- The app is normally hidden; CDP input remains in its webview. Guarded stress builds never launch Explorer: `open_path` retains native folder validation and the command's status writes, but captures OS dispatch to an owned `stress-folder-open.jsonl` audit. Only existing folders inside the marked catalogue are accepted; outside targets are refused. Ordinary releases retain their real Windows opening implementation. A legacy Boards test previously bypassed the source-keyword safety guard through UI clicks; its evidence and isolation correction are disclosed in BUGS.md. OS delivery to Explorer remains uncertified by the hidden campaign.
- Core and native-suite launchers require an exact executable SHA256 recorded with `folderDispatch=captured-no-os-launch` in `quality-reports/stress-48h/guarded-builds.json`. Product metadata alone cannot admit an older unguarded stress EXE or a normal EXE. The registry records native guard proof; obsolete unguarded attempts cannot be resumed with the current launchers. Global clipboard/shell/native-picker source guards remain in place. No random mouse/keyboard input is sent to other applications.
- Do not execute a preserved legacy native module directly: it can embed an old executable path. Reproduce it through the current guarded launcher with a registered immutable stress EXE; keep the original module as evidence.
- Passing native suites can remove only their generated fixture tree after a no-links/reparse-point check. Disappearing WebView temporary entries are tolerated specifically as ENOENT; Windows cleanup locks receive bounded retries and a recorded deferred-cleanup warning. Unexpected filesystem failures are not ignored. Failed evidence is preserved.
- Scope comparisons normalize both sides to Windows namespaced syntax before checking containment, so Rust's canonical `\\?\C:\...` and UNC paths are treated consistently. Roots, sibling directories, traversal, other drives/shares and device namespaces still fail the guard. The backup-retention native probe creates seven verified archives, retains five and checks media/catalogue preservation after restart; it does not modify a failed campaign's fixtures.

## Workloads and timing

The controller counts completed workload time with monotonic phase timers, separately from UTC wall time. Pure waiting between workloads is not credited. Sleep or heartbeat gaps above two minutes disqualify uninterrupted testing. Status contains actual active seconds, wall seconds, build hash, seed, current phase, counts and the longest heartbeat gap. The manifest's deadline is an initial estimate: 48 active hours can take more than 48 wall-clock hours.

| Active hours | Emphasis                                                                           |
| ------------ | ---------------------------------------------------------------------------------- |
| 0–4          | Common workflows, baseline resources, 20 Hz activation bursts                      |
| 4–12         | Extra image pastes, import/invalid input and deletion recovery                     |
| 12–20        | Actual 2D canvas/Room/review rendering, repeated zoom/pan and a long-lived session |
| 20–28        | Seeded shuffled combinations of unrelated features                                 |
| 28–36        | Frequent close/reopen and persistence/integrity checks                             |
| 36–44        | Additional native write bursts and mixed regression workloads                      |
| 44–48        | Repeated integrity/core checks and final qualification                             |

Core cycles exercise rollover modes and renaming, 12 rapid profile-image replacements, closing a profile during a save, deliberately repeated paste keys, wrong/correct typed Delete and a separate final confirmation, Undo/Redo, three-column/focus switching, cursor zoom, Space hand-pan/momentum, Reset, search, concurrent native review writes, reversible moves, all ten authored Room themes, Notes autosave, Director movement/history, Light/Dark, review navigation and metadata/media assertions. The structured rapid-control burst activates at 20 attempts per second and records actual timestamps.

Dependent delete → Undo → Redo → Undo assertions wait for both the native record state and the visible enabled history control. Native commit can precede the UI refresh; the app intentionally refuses overlapping history actions while busy. `probe-history-readiness.mjs` delays only delivery of real UI refresh responses by 1.5 seconds, verifies both normal/Fit-zoom sequences and restart, and records shortcut readiness before the app handles each key. The rapid unrelated activation/paste bursts remain unchanged.

Native photos-per-row checks await the actual Zen-mode class and poll the same strict focus geometry for at most five seconds after fullscreen/viewport changes. Two animation frames alone do not prove ResizeObserver/React has consumed a new native viewport. `probe-focus-layout.mjs` uses the actual assertion body with a controlled 500 ms viewport-observer delay, verifies three sizes and unchanged portraits across restart, then runs all nine native photos-per-row scenarios. Margin, photo-size, row-count and data-preservation tolerances remain unchanged.

The image corpus covers 1-pixel, alpha, landscape/portrait, JPG/PNG/WebP, 4K/8K, Unicode/long filenames, duplicate native imports, test-only file rename/delete and corrupt/truncated/empty/missing inputs. Pixel dimensions, retained originals and rejected-operation invariants are checked. Additional native suites cover the broader features listed in the matrix. A dedicated native 8K paste-and-immediate-close probe reproduces the discovered shutdown bug and verifies its repair.

The repeating 12-image paste corpus uses mostly solid synthetic colours, text and a small gradient patch, retaining its original dimensions up to 2048×1152. This bounds compressed storage while still exercising decoded pixel allocation and real import/crop/commit work. Albums and Undo history deliberately retain photos, so repeatedly importing full-image gradients would exhaust the operational storage budget during two days; that growth alone is not a leak. Separate format/large-image and native suites retain their varied cases. The delayed-load regression also measures the real app-managed bytes after 12 pastes; its calibrated result is recorded in BUGS.md. This is not a two-day high-entropy photographic-corpus qualification.

Every third long-run session closes during an accepted 8K paste and verifies its saved result. Every twelfth session deliberately terminates only its own process during that in-flight operation; recovery accepts the previously acknowledged state or a complete new photo, and requires intact database/foreign keys and existing referenced media. Normal shutdown must finish the accepted paste. All other acknowledged names, category positions, boards and notes must match the next process's fingerprint.

The controller rotates full native regression suites between app sessions. Each suite gets its own data/media/WebView root and saved source hash/transformed script, logs and screenshots. Legacy ordinary deletion flows complete the current typed Delete step using the existing helper; suites that explicitly test the typing gate retain their own negative assertions. No final-confirmation or data-preservation assertion is removed. The old Feedback close helper is translated to the real Tauri close request because the test window is hidden.

Boards cover replacement retains the previous managed file while Undo references it. The native suite checks both files, Undo/Redo and unchanged original bytes instead of expecting immediate deletion. `probe-board-retention.mjs` verifies Undo across restart, Redo, expired-history cleanup of only the unreferenced old cover, current/source/sentinel preservation, native captured folder-open metadata and outside-catalogue refusal, then runs the complete Boards suite. Its `--legacy-expectation` option reproduces the obsolete immediate-delete assertion without opening another application. The Boards settings baseline is captured after its own explicit category-focus action has intentionally returned portrait zoom to 100%.

`qualify-native-suites.mjs <from> [until-exclusive]` is a short native preflight, never credited toward 48 hours. It uses the same guarded executable checks, fixture containment and global controller lock. Its generated child-process bridge uses `globalThis.process` because a legacy module can declare a local variable named `process`; a VM regression executes the actual generated prefix with that shadowing. Native app start/exit messages include the launching Node parent identity. A failed driver must preserve its fixtures and any recorded app identity for audited cleanup.

Legacy interaction tests follow the latest user contracts: one shared canvas with visible outer scrollbars and zero inner column offsets; 1–1600 px zoom without reflow; touching panels and about 2 screen-pixel corners; current blue selection outline; category entry returns to base zoom while All preserves the shared camera; Reset fits with even margins within the existing zoom floor. Tests use visible canvas coordinates and await actual fullscreen/resize/persistence transitions. The superseded toolbar slider, independent inner scrolling, original pink shell and immediate cover deletion are not current requirements. Geometry, Undo, media/source/sentinel and record-preservation assertions remain explicit; failures in preserved attempts are not erased.

`node scripts/stress/qualify-native-suites.mjs <first-suite-index>` runs a short isolated preflight of the remaining native suites, using the same capture-attested EXE and exclusive controller lock. Its PASS is never a 48-hour qualification. Failed fixtures remain preserved. A watchdog interruption with a still-recorded native app retains the lock for identity-verified investigation; it does not kill by PID alone.


The native pan-momentum suite captures its release position and complete animation in the renderer at trusted pointer release. A delayed driver read must not become the release baseline after coasting has already finished. `node scripts/stress/probe-pan-observation.mjs` injects a 1.2-second delay in compact-view observation while retaining the original travel, deceleration, synchronized-column, zero-inner-scroll and record-preservation assertions. This uses a fresh capture-attested native fixture and the global controller lock; it never changes app momentum settings. The first diagnostic reproduction and the failed 28.97-hour campaign remain preserved as described in BUGS.md.

## Observability and limits

`scripts/stress/limits.json` configures working-memory, fixture/artifact storage and minimum free-disk budgets without editing source. Defaults: 3 GiB process-tree working memory, 3 GiB fixture data, 5 GiB run artifacts and at least 5 GiB free on C:. A reached operational budget is an investigation/partial-result condition, not proof of a product leak or defect. No real drive is intentionally filled.

The independent supervisor checks the controller heartbeat every five seconds. The controller publishes every ten seconds, captures failure details/screenshots, and samples owned app/WebView processes approximately every 30 seconds and after cycles. Samples include working/private memory, cumulative CPU time, handles, threads, GDI/USER objects, process start identities and disk I/O counters. Windows GPU-engine/dedicated/shared-memory counters are recorded when exposed; unavailable counters carry a reason. The main webview also records bounded animation-frame intervals, long tasks and JS heap size when available. Background animation timing is not physical-monitor FPS.

Main counters and raw actions/seed are in status/events; `resources.jsonl` preserves the time series. The report generator streams large event logs rather than loading the whole action history into memory. A final review must compare equivalent workloads, warm-up versus steady state and the extended session; restarting periodically is not proof that leaks do not exist.

The `process-lifetime-v2` sampler checks process start identity and captures a valid handle before reading GUI counters. A process that exits or changes identity during discovery is recorded with an explicit skipped-process reason; absent roots have unavailable rather than zero memory. `SampleComplete`, `RootAvailable`, stage durations and `SamplerVersion` accompany each new snapshot. CIM discovery and GPU queries have three-second operation limits within the controller's existing 15-second command deadline. Stage breadcrumbs go to stderr for diagnosing a failed command. Unexpected process-reading errors still fail the sample, and unavailable GPU counters still retain their reason.

Reports count sampling-command failures separately and exclude incomplete/unavailable working-memory snapshots from their statistics. Legacy finite samples remain identifiable as `original-v1`; their missing completeness metadata cannot be reconstructed. The sampler race fixtures cover missing handles, exited processes and PID identity changes; a real owned helper-process test verifies normal collection followed by explicit root disappearance. Reporting tests prevent missing/partial data from becoming false zero measurements.

A separately invoked diagnostic sampler can be replaced atomically without restarting or changing the application/controller/workload. Such a repair must preserve the original manifest/frozen sources and append its actual time, before/after source hashes, binary identities, verification and continuity decision to `diagnostic-revisions.jsonl`, with copied sources/evidence under `diagnostic-revisions/`. Reports include that history and all prior missing/error samples. This exception applies to external diagnostics only: application or workload changes still require a fresh qualifying run. The active run's first such revision was applied at `2026-10-30T22:00:52.0531778Z`; its clock was not reset and earlier failed-run time was not added.

## Evidence and verdict

Reset framing retains the existing size-1 zoom floor (scale 1/72). A 333-person one-photo-per-row category can remain taller than a 522 px viewport at that limit. The native bounds report records this condition and verifies the final row is still reachable; it does not certify complete fit. Full-fit margin assertions remain strict for layouts representable within the supported zoom range. This capability limit belongs in the final report rather than being reported as a successful universal full-fit check.

`test-data/stress-48h/active.json` points to the active run. Inside it:

- `manifest.json`, frozen harness sources/hashes, immutable test EXE and production EXE hash;
- `status.json`, `watchdog.json`, supervisor/controller/native logs;
- `events.jsonl`, `resources.jsonl`, failures/screenshots and per-suite evidence;
- `diagnostic-revisions.jsonl` and copied diagnostic sources/evidence when an external sampler/report repair occurred;
- generated `report.json` / `REPORT.md`.

The report stays PARTIAL while incomplete or awaiting engineering review. An unexplained failure is FAIL until investigated. Full PASS requires 172,800,000 measured active milliseconds on the final build, no disqualifying interruption/unresolved defect, coverage/restart/integrity gates, credible leak/performance review and a recorded approved final review. A simulated clock, a pilot, a process merely remaining open or the calendar deadline passing cannot pass.

There is no 3D model/camera/shader renderer in this repository. Room is a themed collection directory; real WebView/2D rendering is tested instead. Physical Alt+Tab/focus, fully visible minimize/maximize interaction, clean-machine/second-PC deployment, OS clipboard transport, physical disk exhaustion, GPU device-loss injection and thermal sensors are not certified by this hidden campaign. They remain explicit limitations rather than fabricated passes.

See `quality-reports/stress-48h/CONTROL_INVENTORY.md` and `feature-inventory.json` for the static discovery of 655 JSX interaction surfaces and 63 native commands, plus `TEST_MATRIX.md` and `BUGS.md` for coverage and confirmed repairs. Static discovery is not a claim that every dynamic branch has executed.

Native zoom/pan geometry checks use `scripts/stress/canvas-settling.mjs` to wait for actual dragging/coasting to finish before assigning the origin and measuring virtual row zero. Assigning scroll offsets alone does not cancel momentum. `node scripts/stress/probe-zoom-pan-settling.mjs --legacy-reset` reproduces the old reset-during-coast race at trusted pointer release; default mode verifies the same corrected helper, first-row readiness, unchanged records and restart. The original functional layout and gesture assertions remain. This is harness synchronization, not a product change or an app feature being disabled.
