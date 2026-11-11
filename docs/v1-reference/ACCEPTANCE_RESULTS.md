## Director’s Desk — 30 October 2026

PASS: final frontend formatting, ESLint, TypeScript, 198 tests / 48 files and production build; 79 Rust tests, Rust formatting and Clippy with warnings denied. Desktop Windows debug/release builds and the isolated offline Director workflow pass. The module uses typed local documents and independent history without a schema change; only a read-only fullscreen-state capability was added.

The Director suite covers 15 scenarios: named board creation and a bounded visual library; real dragging/resizing and Undo/Redo; grouped movement; editable notes/swatches/labelled connections; owned reference imports with unchanged chosen originals; live shared name/photo resolution and profile opening; hand-pan/zoom invariants; clean fullscreen presentation with editing shortcuts blocked and Escape restoration; whole-board PNG/PDF export with existing-file preservation; protected object removal preserving the catalogue; copying a saved Notes entry while retaining its source; full process restart; portable merge into another root with history-only media and stable portrait IDs; compact Dark Mode; and protected board deletion with a verified safety backup. The run begins with catalogue Name Editing Mode enabled to exercise workspace isolation. PNG export, Light/Dark canvas and presentation screenshots were visually inspected. Connection labels render above nearby objects and long library names wrap.

Existing grouped selection/protected deletion 12, Dark Mode 11, Catalogue tools 14, Keep-style Notes 5 and photos-per-row 9 also pass: 66 native scenarios total, zero page errors. Frontend tests additionally prove cursor-anchored geometry, group moves without double movement, connection cleanup, ungrouped content retention and retained item drafts on rejected saves. Rust tests cover stale revisions, geometry/group/edge/media validation, independent history/restart and portable images held only by history.

Evidence: evidence/director-final-check.log, director-final-rust.log, director-clippy.log, director-debug.log, director-native.{log,json}, director-release.log, director-regression-*.log and the current six native JSON reports. Release hash/size and checkpoint are recorded in BUILD_REPORT.md. Tests use separate debug catalogue/media/WebView roots and blocked networking; no live user catalogue or linked source folder was opened/modified. This is targeted current verification rather than every historical manual test or a second-PC installation test. The existing Vite main-chunk advisory remains visible.
## Separate laptop edition and three-column round trip — 28 October 2026

PASS: formatting, ESLint, TypeScript, **191 frontend tests / 45 files**, production frontend build, **75 Rust tests**, Rust formatting and Clippy for both default and laptop features with warnings denied. Both Windows debug editions and optimized releases build successfully. Laptop release has separate product/application identity and no example collection initialization; the desktop edition retains its previous catalogue identity.

The new offline native round-trip suite passes **9 scenarios**: desktop verified UI export; empty three-column laptop with no focus/advanced destinations; acknowledged import and safety backup; actual editor renaming/dragging/cross-category movement; filename-based PNG import and row counts; returned desktop updates preserving its links/notes and extra portraits; repeated import without duplicate portrait IDs and corrupt-archive rejection; desktop restart; and laptop restart/minimum 1180×720/Dark framing. Rust tests also exercise cover-crop bytes in a different data root, named links/ratings, Undo/Redo, missing media, invalid row settings, missing category slots and trashed-ID rollback including new media cleanup. Source sentinels remain unchanged. Screenshots for laptop, returned desktop and minimum Dark view were visually inspected.

Desktop regressions pass photos-per-row **9**, grouped selection/deletion **12**, drag insertion **10**, Dark Mode **11** and Catalogue tools **14**: **65 native scenarios total**, zero page errors. Evidence: `evidence/laptop-*.log`, `laptop-transfer-native.json`, the five current regression JSON reports and `laptop-{three-columns,returned-desktop,minimum-dark}.png`. Release sizes/checksums and selected-source checkpoint are recorded in BUILD_REPORT.md. No database schema, capability or runtime dependency changed. Tests used isolated debug catalogues and blocked networking, without opening the live user catalogue/source folders. This verifies two separate app identities/data roots on this Windows machine rather than installation on a second physical laptop. The existing Vite chunk advisory remains visible.

## Full-width category focus — 28 October 2026

PASS: formatting, ESLint, TypeScript, **188 frontend tests / 44 files**, production frontend build, **72 Rust tests**, Rust formatting and Clippy with warnings denied, and Windows debug build. The extended photos-per-row native suite passes **9 scenarios**, including independent Auto/manual focus settings, full-width first/last-photo geometry, sparse 4K rows with unchanged photo dimensions, Zen/resize behaviour, overview restoration, fixed zoom rows, native validation and restart/data preservation.

Existing Reset framing **9**, browsing tools **9**, grouped selection/deletion **12**, Catalogue tools **14**, scrub zoom **5**, drag insertion **10** and Dark Mode **11** also pass: **79 native scenarios total**, zero page errors. The full-width and sparse 4K screenshots were visually inspected. New camera coverage verifies preservation through the browser's temporary resize scroll clamp. Evidence: `evidence/wide-focus-*.log`, the eight current native JSON reports, and `wide-focus-{category,sparse-4k}.png`. Release delivery is recorded in BUILD_REPORT.md. Tests used isolated offline debug catalogues; the live catalogue/source folders were not opened or modified. No schema, capability or runtime dependency changed. The existing Vite chunk advisory remains visible; this records targeted verification rather than every historical manual test or another-PC certification.

## Typed Delete check and separate confirmation — 28 October 2026

PASS: formatting, ESLint, TypeScript, **184 frontend tests / 44 files**, frontend production and Windows debug builds. Six new component tests cover wrong/blank/case/padded text and forced-submit rejection, a genuinely separate second dialog with no early deletion, Cancel/reopen reset, Escape, protected batches versus ordinary edits, and Studio form-submit protection. Existing category/password/app-scope tests complete the new first step and retain their original assertions.

The isolated/offline native selection suite now passes **12 scenarios**, including explicit wrong-text/forced-submit checks, single deletion/Undo, typed selected/menu/Delete-key paths, Studio unsaved-project preservation/deletion and tag cancellation/reset/deletion. Legacy Delete all **8**, category deletion **6**, Catalogue tools **14**, Dark Mode **11** and red folder cues **6** pass: **57 native scenarios**, zero page errors. Legacy destructive-action suites perform the word step through a shared interaction helper, retaining final-confirmation/password/backup/transaction assertions; the explicit typing tests use no automatic handler. First/second dialog screenshots were visually inspected. Evidence: `evidence/delete-word-*.log`, `group-selection-native.json`, the respective native regression JSON reports, and `delete-word-{prompt,final}.png`. Release delivery is recorded in BUILD_REPORT.md. No Rust/data/schema/capability/runtime dependency changed; no Rust test rerun was required for this frontend-only flow. The live catalogue and user source folders were not opened/modified. The existing Vite chunk advisory remains visible; this is targeted verification rather than every historical manual test or another-PC certification.

## Drag selection and group actions — 28 October 2026

PASS: final formatting, ESLint, TypeScript, **178 frontend tests / 43 files**, frontend production build, **71 Rust tests**, Rust formatting and Clippy with warnings denied, debug Windows build and optimized release build. The new isolated/offline native suite passes **9 scenarios**: automatic real mouse marquee; ordered grouped same/cross-category drops and Undo; cursor-adjacent selection menu and confirmed/cancelled deletion; toolbar moves and protected Delete-key input handling; Space pan priority; selection after Ctrl-wheel zoom; virtual edge scrolling and cancellation; and themed collection/Dark controls. It also checks linked-folder sentinel/photo preservation and notices clearing the action bar. Existing drag **10**, cursor menu **8**, scrub zoom **5**, Catalogue tools **14**, red folder cues **6** and Dark Mode **11** regressions pass: **63 native scenarios**, zero page errors. Selection screenshots were visually inspected. New Rust tests cover grouped move persistence/Undo/Redo, full validation rollback and isolated collection order. Evidence is in `evidence/group-selection-*.log`, `group-selection-native.json` and `group-selection-{gallery,collection}.png`; release bytes/checksum and checkpoint are recorded in BUILD_REPORT.md. No schema/capability/dependency change. Only isolated debug catalogues were used; live user data/source folders were not modified. Existing Vite chunk advisory remains visible; this is targeted verification, not every historical manual acceptance item or a second-PC installation test.

## Unlinked portrait cue — 28 October 2026

PASS: formatting, ESLint, TypeScript, **172 frontend tests / 42 files**, production frontend build, Windows debug build and optimized release build. The cue's isolated native suite passes **6 scenarios**; existing Dark Mode **11**, drag insertion **10** and cursor-menu **8** also pass: **35 native scenarios**, zero page errors. Gallery Light/Dark and collection screenshots were visually inspected. Cue conditions distinguish an absent folder link from an unavailable stored path and count named profile links. Profile removal of the last named link updates the open gallery; default links and Studio rosters were checked as well. The overlay preserves card actions and photo files. Evidence is in `evidence/unlinked-cue-*.log`, `unlinked-cue-native.json` and `unlinked-cue-{light,dark,collection}.png`; release bytes/hash and checkpoint are in BUILD_REPORT.md. No backend/schema change or Rust test rerun for this frontend-only change. Only isolated debug catalogues were used; no live catalogue/source files were modified. The existing Vite main-chunk advisory remains visible.

## Full Studio upgrade — 27 October 2026

PASS: all ten additions are implemented in the existing app. `npm run check` passes formatting, ESLint, TypeScript, **170 frontend tests / 42 files** and the production frontend build. **68 Rust tests**, Rust formatting and Clippy with warnings denied pass. Development builds passed after the data foundation, interface integration and final fixes. The optimized release build and delivered checksum are recorded in BUILD_REPORT.md.

`scripts/native-power-upgrade.mjs` passes **13 offline Windows scenarios** against isolated 1,000-record and merge-destination catalogues: independent album photos/crops/cover controls; named folders and file preservation; keyboard review and auto-advance; independent project decisions/notes; live Smart Room doorways; acknowledged CSV mapping/atomic metadata/Unicode/multiline/order preservation and overwrite rejection; durable inbox duplicate/error/retry handling; colour indexing/reference matching; reviewed old-orphan cleanup; Trash recovery; full backup replacement; process restart/verification timestamps/1180×720 Light/Dark; and portable merge with rewritten album paths and repeated-merge stability. Zero page errors. Album, project, Smart Room, inbox, colour, storage and minimum-size screenshots were inspected.

Existing native regressions pass **84 scenarios**: Navigator/review/sidebar 9, Reset 9, scrub zoom 5, drag insertion 10, Dark Mode 11, real Windows clipboard/profile paste 6, Catalogue tools 14, 10,000-record scale 4, cursor menus 8 and Fit 8. **97 native scenarios total**. The scale fixture mounted 99 cards; its 10,000-record bulk rename took 3,311 ms with 304 UI heartbeat ticks, Undo 4,080 ms and search 48 ms in this run. These are fixture measurements rather than guarantees for every machine or image collection.

Verification exposed and fixed a multi-UPSERT Undo-header conflict, checkbox-focused review shortcuts, inactive-album duplicate matching and CSV order preservation. Profile restart automation now uses a fresh debugging port, and cursor tests choose actually visible portraits rather than photos obscured by the Navigator; interaction assertions remain intact. New unit tests cover strict CSV round trips/errors, rule evaluation, colour distance, project review isolation/notes, shortcut focus rules, quick-tag native arguments, live Room counts, project command search, CSV acknowledgement, migration safety, resumable inbox data and one-header multi-UPSERT Undo.

Schema 7 upgrades additively with a schema-6 SQLite safety copy; owned image paths and recovery payloads participate in backup/merge and retention. No runtime dependency or capability was added. Tests did not open/modify the live desktop catalogue or linked source folders. Inbox scans are explicit/nonrecursive, colour matching uses dominant thumbnail colours rather than semantic/face recognition, and previews/pickers use the documented limits. No claim is made to rerun every historical manual acceptance item or certify installation on a second PC. Vite's main-chunk advisory remains visible. Evidence: `evidence/power-upgrade-native.json`, `power-final-*.log`, `power-native-run.log`, `power-regression-*.log`, `power-release-build.log` and `power-*.png`, plus the current JSON report for each regression suite.

## Navigator, portrait review and sidebar controls — 26 October 2026

PASS: formatting, ESLint, TypeScript, **161 frontend tests / 40 files**, **63 Rust tests**, Rust formatting, Clippy with warnings denied, frontend/debug desktop builds and optimized Windows release build. New unit coverage checks Navigator clipping/letterboxing/preferences, current-photo/fallback/stale-response/retry/fullscreen review behavior, ordered review selection, sidebar defaults/keyboard controls and native settings validation/persistence/atomic rollback.

The new isolated native browsing suite passes **9 scenarios**: virtualized 1,000-record Navigator navigation (including no-jump box grabs); show/hide/size/focus/theme settings; a retained 1200×1800 original versus legacy/missing photo fallback; fullscreen/camera restoration; profile/context-menu entry; collection-local search/sort; sidebar drag/cancel/keyboard; collapse/alignment/restart persistence/default reset; and 1180×720 Light/Dark usability. Existing regressions pass **35 scenarios**: Reset framing 9, scrub zoom 5, insertion animation 10 and Dark Mode 11. **44 native scenarios total**, zero page errors, unchanged fixture portrait/category records. Navigator, original review, collapsed sidebar and minimum-size Light/Dark screenshots were visually inspected.

Evidence: `evidence/browsing-tools-native.json`, `browsing-*.png`, `browsing-final-frontend.log`, `browsing-final-rust.log`, `browsing-final-clippy.log`, `browsing-final-debug.log`, `browsing-*-regression.log` and `browsing-release-build.log`. Release bytes/hash are in BUILD_REPORT.md. No schema migration/new capability/dependency; settings reuse the existing table. The live desktop catalogue, original files, linked folders and Collage Atelier project were not changed. Legacy thumbnails cannot recover missing original detail. Vite's >500 kB main-chunk advisory remains visible; no warning threshold was relaxed. This is targeted current verification, not a claim to rerun every historical test or test another PC.

## Portrait drag insertion animation — 23 October 2026

PASS: `npm run check` (format, lint, TypeScript, 151 tests / 37 files, production frontend build), debug desktop and optimized Windows release builds. New unit coverage: boundary geometry, partial/single-column rows, no-op moves, collision-free offsets, scaled coordinates, drop-only writes, cancellation and disabled reordering. Native insertion suite: 10 PASS, including real mouse dragging as well as generated DragEvents, preview-only hover, stable targets, cancellation, reload persistence, wrapped rows, cross-category/scaled Dark view, reduced motion, blocked modes and collection-only ordering. Existing regressions: Reset 9, scrub zoom 5 and Dark Mode 11 PASS — 35 native checks total, zero page errors. Reset suite was rerun successfully after an initial fullscreen automation visibility timeout during concurrent release compilation. Screenshot inspected. No Rust/schema/API or capability changes; backend tests were not rerun. Tests used isolated catalogues. Release path/checksum are in BUILD_REPORT.md.

## Sidebar aligned with the canvas — 23 October 2026

PASS: CSS-only layout change. Sidebar controls now start at the shared canvas top edge and end at its bottom edge; the brand remains above. Native measurements matched exactly at y=160 in Light/Dark at 1920×1080 and 1180×720, with matching bottom edges at y=1056 / 696. Focus alignment and Zen hiding also pass. Screenshot inspected. `npm run check`: formatting, ESLint, TypeScript, 144 frontend tests / 35 files and frontend build PASS. Debug desktop build and the existing 11-scenario offline native Dark Mode suite PASS, zero page errors. No backend/schema changes; Rust tests were not rerun for this CSS-only change. Release EXE/checksum details are in BUILD_REPORT.md. Live data and linked folders untouched.

## Dark Mode verification — 23 October 2026

PASS: 144 frontend tests / 35 files, 61 Rust tests, formatting, ESLint, TypeScript, Clippy, frontend/debug/optimized Windows builds. The isolated offline native theme suite passes 11 checks (default Light; immediate Dark; original colours preserved; native window theming permission; menus/pickers; profile photo unaffected; Customise/Light restoration; tools; Backup/Feedback/Boards; Room/Tags with authored themes intact; 1180×720 layout; full process restart and unchanged records). Related checks are grouped into eleven named scenarios. Reset framing 9 and scrub zoom 5 also pass: 25 native checks total, zero page errors. Screenshots reviewed. Evidence and delivered EXE hash are recorded in BUILD_REPORT.md. Live catalogue/linked folders were not changed.

# Acceptance Results — 2026-10-01

## Right-drag enlargement / left-drag reduction — 19 October 2026

PASS: the Zoom tool now zooms in when dragged right and out when dragged left, including Zen/focus. Reversing to the original click position restores the original zoom. Tooltips match. Zoom remains anchored to the original pointer point; wheel zoom, Space pan, limits, saved zoom, the 144 px grid margin and row-count geometry retain their existing behavior.

Formatting, ESLint, TypeScript, **126 frontend tests in 29 files**, frontend/development builds and optimized release build pass. **24 native Windows checks PASS**: scrub zoom 5, canvas/grid margin/scrollbars 10, row counts/snug boundaries 9. Zero page errors and unchanged fixture records in isolated debug catalogues. Evidence: `evidence/zoom-right-*.log` and the corresponding native JSON reports. Production data and linked folders were not opened or modified. No Rust/schema changes or backend test rerun; release/checksum details are in `BUILD_REPORT.md`. Historical acceptance entries retain their original scope.

## Roster home margin follows the grid reference — 19 October 2026

PASS: the roster starts three grid squares from the top and left of the canvas. Native measurements are exactly **144 px on both axes** against a **48 × 48 px stationary grid**. Reset view restores this margin at the current zoom; Fit restores original zoom and the margin. Existing photo size, snug category borders, shared panning/momentum, native scrollbars, focus/Zen and pointer-anchored zoom remain functional.

Formatting, ESLint, TypeScript, **126 frontend tests in 29 files**, frontend/development builds and optimized release build pass. **40 native Windows checks** pass: canvas/frame/scrollbars 10, row-count/boundary geometry 9, cursor menus 8, Fit/menu/restart 8, scrubby zoom 5. Reset margin assertions cover enlarged zoom, minimum/large window sizes, focus/Zen and pan. All reports have zero page errors and preserve fixture portrait/category records. Screenshot `evidence/roster-grid-margin-native.png` was visually inspected.

Evidence: `evidence/roster-grid-*.log`, the screenshot above and existing canvas/row-count/menu/Fit/zoom native JSON reports. Testing used isolated debug catalogues; production data and linked folders were not opened or modified. No Rust/schema/dependency change or backend test rerun. Release and checksum details are in `BUILD_REPORT.md`; historical acceptance entries retain their original scope.

## Snug category boundaries — 19 October 2026

PASS: manually selected row counts size the category perimeter to the thumbnail row with the existing inner padding; fewer photos no longer leave the former category width as a large empty right margin. Neighbouring categories follow the boundary, without resizing photos or overlapping. Auto retains its usual composition. Narrow headers wrap their controls instead of imposing extra empty width, including a one-photo category at the minimum supported window size.

Formatting, lint, TypeScript, **125 frontend tests in 29 files**, frontend/development builds and optimized Windows release build pass. **9 native row-count checks** and **30 existing Windows regressions** pass with zero page errors. New native measurements cover equal-width photos and snug 1/2/4-photo category boundaries, approximately 15 px side insets including native border rounding, 8 px inter-category gap, minimum-window controls, and unchanged records. Zoom, shared panning/scrollbars, Focus/Zen, Auto, invalid inputs, virtualization, navigation and restart remain covered. Screenshot `evidence/snug-category-boundaries-native.png` was visually inspected.

Evidence: `evidence/photos-per-row-native.json`, existing canvas/menu/Fit/zoom native reports and `evidence/snug-columns-*.log`. All native testing used isolated debug catalogues; production data was not opened or modified. This corrects the preceding entry's reserved category width for fewer columns. No Rust/schema changes or backend test rerun; release/checksum details are in `BUILD_REPORT.md`. Historical entries retain their original scope.

## Row count independent of portrait size — 19 October 2026

PASS: Photos per row changes wrapping only. Thumbnail width/height and row height remain unchanged at the same viewport/focus/zoom. A category reserves the normal header width for fewer columns and expands horizontally for more same-sized photos, shifting later categories without overlap. Shared horizontal scrolling/Space-pan can reach those wider rows. Editing the count stops momentum while preserving the view instead of resetting it.

Formatting, ESLint, TypeScript, **124 frontend tests in 29 files**, frontend/development builds pass. Added layout/track tests cover unchanged photo dimensions, wrapping, automatic fallback, 10,000 records, viewport composition and non-overlapping wider tracks. **8 native photos-per-row checks** pass, including exact width/height comparisons at 1/3/5/7/24, 5/7/6 category equality, zoomed count changes, 24th-column reachability, invalid input, focus/Zen/resize, Auto, native cursors, shared scrolling, Reset/Fit, search/navigation, full restart and unchanged 1,000 fixture portraits/categories. **30 existing Windows checks** also pass: canvas/scrollbars 9, cursor menus 8, Fit/menu/restart 8, scrubby zoom 5. All reports have zero page errors. Screenshot visually inspected.

Evidence: `evidence/photos-per-row-native.json`, `evidence/photos-per-row-native.png`, existing canvas/menu/Fit/zoom native reports and `evidence/fixed-size-row-count-*.log`. Production data was not opened or modified; prior 300-card counts remain unchanged. No Rust/schema/dependency changes; backend tests were not repeated for this frontend geometry correction. Release details are in `BUILD_REPORT.md`. Historical entries retain their original scope; this correction supersedes the previous size-changing row-count behavior.

## Per-category photos per row — 19 October 2026

PASS: each main-gallery category has a Photos per row box with independent automatic saving for integer counts 1–24 and an Auto reset. Automatic layout remains the fallback for existing catalogues. Explicit counts remain fixed through zoom, Focus/All, Zen and viewport resize. Valid changes reset pan without changing zoom or records. Invalid/unfinished input stays local; native settings validation rejects invalid batches atomically. Vertical virtualization accounts for the taller heading and different row heights.

Formatting, ESLint, TypeScript, **121 frontend tests in 28 files**, **47 Rust tests**, Rust formatting, Clippy with warnings denied, frontend and development builds pass. **7 new Windows checks** cover a 5 / 7 / 6 arrangement, independent saving, real keyboard/wheel controls, invalid UI/native requests, boundaries 1/24 at 1180×720, header bounds and dense-row visibility, focus/Zen/resize, anchored wheel/scrub zoom, shared panning/scrollbars/Reset/Fit, Auto with the Zoom tool selected, search/navigation, full restart and preservation of all 1,000 fixture portrait/category records. A focused input test also verifies Auto under both zoom and held Space. **30 existing Windows regression checks** also pass: scrollbars/shared canvas 9, cursor menus 8, Fit/menu/restart 8, scrubby zoom 5. All reports have zero page errors.

Evidence: `evidence/photos-per-row-native.json`, `evidence/photos-per-row-native.png`, `evidence/canvas-scrollbars-native.json`, `evidence/cursor-menu-native.json`, `evidence/fit-screen-native.json`, `evidence/scrubby-zoom-native.json`. Screenshot visually inspected. The new native suite is repeated after the final Auto presentation adjustment. Production data was not opened or modified; the prior 300-cards-per-category cleanup remains in place. No schema migration or additional permissions/dependencies. Release build/checksum details are in `BUILD_REPORT.md`; historical acceptance entries retain their original scope.

## View menu cursor placement — 19 October 2026

PASS: the View / Fit on Screen menu now receives the current right-click's viewport coordinates and uses the existing fixed-position menu placement. Successive right-clicks replace its position; edge flipping/clamping keeps it inside the window. Keyboard invocation anchors beside the focused element, and later mouse invocation uses a fresh cursor position.

Formatting, ESLint, TypeScript, **115 frontend tests in 27 files**, frontend/development builds pass. The new App test covers repeated mouse placement, single-menu replacement, keyboard anchoring and returning to mouse input. **Eight native cursor-menu checks** (two new View checks plus six portrait regressions) and **eight existing Fit/menu checks** pass with zero page errors. Real input verifies blank canvas/header, repeated clicks, lower/right edges at 1440×900 and 1180×720, keyboard Fit activation, portrait menus after zoom/pan/resize, themed collections, action/focus restoration, restart and data preservation. The View-menu screenshot was visually inspected.

Tests used isolated debug catalogues; production data was not opened. The previous shared canvas behavior and local 300-card-per-column catalogue remain unchanged. No Rust/schema/dependency changes. Release build/checksum details are recorded in `BUILD_REPORT.md`; historical acceptance entries retain their original scope.

## Shared scrolling only — 19 October 2026

PASS: the main portrait gallery has one shared scrollable canvas at every zoom. Wheel input over each category moves all columns together. The columns themselves no longer scroll, and Space-drag/momentum and both native bars operate on the outer canvas only. Full content-height layout and viewport offset updates at original zoom keep bottom cards reachable and virtualized. Focus, Zen, Reset/Fit and anchored zoom remain functional. Section positions are measured after layout to prevent empty columns on return from focus to All.

Formatting, ESLint, TypeScript, **114 frontend tests in 27 files**, frontend and Windows debug builds pass. **9 scrollbar/shared-scroll native checks, 10 pan/runway checks, 5 scrubby-zoom checks and 8 Fit/menu checks** pass in isolated 1,000-card catalogues with zero page errors. Shared-scroll checks verify actual wheel input over every column, equal heading displacement, zero inner offsets, PageUp, bottom-row virtualization, native thumb dragging, focus/Zen/minimum-window/resize behavior, restored visible cards in all three columns, navigation and unchanged records. Final screenshot visually inspected. Three tests for the removed compact-column adapter were retired; remaining hand/momentum/zoom tests were updated for the requested shared behavior, and an original-zoom viewport-offset test was added.

Release details are recorded in `BUILD_REPORT.md`. This update does not change catalogue data or the preceding 300-cards-per-column cleanup. Production data was not opened by native tests. No Rust/schema/dependency changes; backend tests were not repeated. Historical acceptance entries retain their original scope.

## Canvas scrollbars — 19 October 2026

PASS: a persistent pair of 14 px grey canvas scrollbars appears on the right and bottom, including category focus and Zen. Actual native thumb drags pan the whole canvas at original and enlarged zoom without changing crops, inner column offsets or grid column counts. Native dragging retains priority with the Zoom tool selected and Space held. Canvas sizing now uses the usable client width and height, excluding both gutters.

Formatting, ESLint, TypeScript, **116 frontend tests in 27 files**, frontend/development builds pass. **Seven new isolated Windows scrollbar checks**, **ten existing pan/runway checks**, and **five existing scrubby-zoom checks** pass with zero page errors. Checks cover real two-axis thumb input, lower-row virtualization, anchored Ctrl-wheel, momentum interruption/Reset, Fit, Room return, focus, Zen, minimum 1180×720 window and resizing to 1920×1080. All 1,000 fixture portrait records and category metadata are preserved. The scrollbar screenshot was visually inspected. Evidence: `evidence/canvas-scrollbars-native.json`, `evidence/canvas-scrollbars-native.png`, `evidence/pan-runway-native.json`, `evidence/scrubby-zoom-native.json`. Release details are recorded in `BUILD_REPORT.md`.

Native checks used isolated debug catalogues. Production data was not opened. No Rust source, storage schema, capabilities or dependency changes; backend tests were not repeated for this canvas-only update. Historical acceptance entries retain their original scope; this is targeted verification, not a claim to rerun every historical test.

## Wider horizontal gallery spacing — 19 October 2026

PASS: main-gallery thumbnails use an **8 px horizontal gap**, increased from 4 px, with the existing row column counts and vertical spacing rules retained. Overview, category focus and Zen share the metric; whole-canvas zoom scales it naturally. The themed collections' own saved layout choices are retained.

Formatting, ESLint, TypeScript, **114 frontend tests in 27 files**, frontend/development builds and optimized Windows release build pass. All **10 current native pan/runway checks** pass in an isolated 1,000-record catalogue with zero page errors and unchanged portrait/category records. Native measurements: gap **8 px** at scale 1 and **29.3333 px** at scale 3.6667; name padding **2.4 px**. Screenshot visually inspected. Evidence: `evidence/pan-runway-native.json`, `evidence/pan-runway-native.png`, `BUILD_REPORT.md`. Release copy checksum verified. Production data was not opened; no live-data release launch or second-PC test was performed. Rust source unchanged; backend tests were not rerun for this layout-only update.

## Password-protected scoped Delete all — 19 October 2026

PASS: red Delete all is available for a selected category or collection, including focused Zen, and disabled for All/empty scopes. Review names the full scope/count and explains shared-card deletion across collections. Password is masked, checked natively and cleared; acknowledgement is required. Invalid/stale requests cannot expand the scope. A verified safety backup precedes atomic deletion; backup failure or transaction failure preserves the records. Only unused app-owned media is eligible for cleanup. Category/collection definitions, other portraits, Boards, Feedback and linked/source files remain intact. Backup / Restore recovers the deleted records and exact photo bytes.

Formatting, lint, TypeScript, **114 frontend tests in 27 files**, **46 Rust tests**, Rust formatting, Clippy with warnings denied, frontend/development builds and optimized Windows release build pass. **Eight native scoped-deletion/recovery checks**, **six native cursor-menu checks** and **six native profile-paste checks** pass with zero page errors. The deletion test uses 1,000 isolated records, checks native password enforcement/stale ID sets/backup failure, cancellation, source and linked sentinel bytes, unchanged unrelated data, full category and collection process restarts, password reset and a real UI restore. Screenshot visually inspected. Evidence: `evidence/delete-all-native.json`, `evidence/delete-all-native.png`, `BUILD_REPORT.md`.

Production user data was not opened. Destructive checks ran only against generated debug fixtures. Release checksum verified; a live-data release launch, second-PC test and exhaustive rerun of all historical acceptance items were not performed.

## Portrait right-click menu placement — 19 October 2026

PASS: portrait action menus now appear beside the cursor in the main gallery and themed collections, use viewport coordinates through zoom/pan, flip/clamp within window edges and adjust on resize. Keyboard menus anchor to the selected card or ellipsis. A second right-click on another portrait replaces the menu at the new position; outside interaction, Escape, keyboard navigation, disabled actions, focus restoration and action execution remain functional.

Formatting, lint, TypeScript, **109 frontend tests in 26 files**, frontend/development builds and optimized Windows release build pass. **Six new native cursor-placement checks** and **eight existing native Fit/menu regression checks** pass with zero page errors, using isolated 1,000-portrait catalogues. Minimum-window bounds and record preservation were checked; the menu screenshot was visually inspected. Evidence: `evidence/cursor-menu-native.json`, `evidence/cursor-menu-native.png`, `evidence/fit-screen-native.json`, `BUILD_REPORT.md`. Production data was not opened. Release checksum verified; live-data release launch and a second-PC test were not performed. No Rust changes; backend tests were not rerun for this update.

## Portrait profile picture pasting — 19 October 2026

PASS: the profile's photo area now supports **Paste photo** and Ctrl+V without Photo Installation Mode. Pasting updates the shared portrait photo and gallery thumbnail automatically while the profile stays open. Duplicate requests are guarded; invalid clipboard contents preserve the current photo and allow retry; a refresh failure after saving is reported accurately; closing removes paste listeners; tag-search text paste remains native.

Formatting, lint, TypeScript, **104 frontend tests in 25 files**, **41 Rust tests**, frontend/development builds and optimized Windows release build pass. **Six new native clipboard checks** and **nine existing native profile checks** pass with zero page errors. The clipboard suite verifies actual Windows bitmap/PNG input, empty/existing profiles, retry, photo decoding, automatic refresh, three desktop sizes, full restart and preservation of all 1,000 fixture records' non-photo metadata plus original source/linked sentinel bytes. Screenshot visually inspected. Evidence: `evidence/profile-paste-native.json`, `evidence/profile-paste-native.png`, `evidence/profile-native.json` and `BUILD_REPORT.md`.

Validation used isolated debug catalogues; the user's production catalogue was not opened. Release EXE checksum verified; a live-data release launch and second-PC test were not performed. This entry covers the profile paste feature and the listed regressions, not an exhaustive rerun of all historical acceptance items.

## Canvas responsibility refactor — 6 October 2026

PASS for the selected refactor scope: formatting, ESLint, TypeScript, **98 frontend tests in 24 files**, **41 Rust tests**, frontend build, Windows development build and optimized release build. Five new controller tests cover rapid zoom before rendering, compact-column scroll anchoring, lifecycle cleanup, hidden-page Fit/reset and image-drop routing. The original 93 frontend tests passed before and after extraction.

All **37 isolated Windows native checks** passed: pan/runway/grid 10, scrubby zoom 5, Fit on Screen 8, momentum panel 8, category deletion/reduced-column layouts 6. No page errors. The scrubby-zoom anchor measurements match the pre-refactor baseline; pan screenshots were visually compared. Test portrait metadata and linked sentinel files were preserved as asserted by these suites. Production user data was not opened.

The controller/view extraction preserves CSS, fonts, data formats, native operations and input behavior. Source/configuration checkpoint: `C:\Codex\ORGANISATION-refactor-checkpoints\20261006-184020`. Evidence: `evidence/refactor-verification.json` and the five native JSON reports named in `BUILD_REPORT.md`. Release copy checksum verified; release launch against live data and a second-PC test were not performed. This update does not claim to rerun every historical acceptance item. The build report records an unrelated pre-existing settings-save/close failure-path concern for follow-up.

## Category deletion — 6 October 2026

PASS: six isolated native checks cover mouse/keyboard category menus, required transfer destination, cancellation, stale confirmation, focused deletion, two/one full-width columns, settings/customisation, last-category guards, zoom/panning/reset and full restart. All 1,000 test portraits retain IDs/metadata and an actual linked-folder sentinel file stays unchanged. Three new Rust checks cover movement/crop/tag preservation, invalid/stale/last-category rollback and backup merges with fewer categories. Frontend confirmation tests exercise empty categories and failure/retry. Evidence: `evidence/delete-category-native.json`, `evidence/delete-category-dialog.png`, `BUILD_REPORT.md`.

## Momentum Pan controls — 6 October 2026

PASS: compact non-modal panel in normal and Zen views, immediate independent controls, Momentum Off with retained hand dragging, three distinct presets, Custom indication, keyboard sliders, automatic save/full restart, defaults, Escape/focus restoration and navigation dismissal. Eight native checks on an isolated 1,000-record catalogue preserve portrait and section snapshots. The controlled gesture traveled approximately 82 px with Precise, 284 px with Balanced and 906 px with Long Glide. Three desktop viewport checks pass. All 84 frontend tests and 38 Rust tests pass; native momentum, scrubby zoom and Reset view regressions pass. Evidence: `evidence/momentum-panel-native.json`, `evidence/momentum-panel-native.png`, related regression JSON files and `BUILD_REPORT.md`.

## Front-page column colour pickers — 1 October 2026

PASS: each header circle and section menu opens the live 36-pastel/custom colour picker, with immediate independent backgrounds, synchronized Customise values, validation and automatic persistence. Six targeted native checks, eleven Customise checks, seven category checks, 58 frontend tests, formatting/lint/typecheck and frontend/debug/release/NSIS builds pass. Tests cover keyboard and menu entry, dismissal, three desktop sizes, full restart, invalid drafts and database-failure retry. Production verification opens all three pickers read-only, decodes all 100 photos offline and preserves the complete catalogue checksum. Evidence: `evidence/front-colour-native.json`, `front-colour-release.json`, their screenshots and `BUILD_REPORT.md`.

## Column pastel choices — 1 October 2026

PASS: 36 named pastel shades per column, compact chooser, independent immediate backgrounds, persistent section-ID colours, custom colour picker/hex control and keyboard Escape. Eleven native Customise checks pass, including full process restart and preservation of portraits/images/boards; both 1366×768 and 1920×1080 layouts fit. Formatting/lint/typecheck, 56 frontend tests, 29 Rust tests and debug/release/installer builds pass. Read-only normal release verification sees all 36 choices for each real column and unchanged catalogue checksums/all 100 decoded photos. Evidence: `evidence/customise-native.json`, `palette-release.json`, `BUILD_REPORT.md`.
## Compact category switcher — 1 October 2026

PASS: centred middle-column segmented control is 15% narrower, 44px high and 6px higher. All four focus options and selected styling pass normal release verification. Formatting/lint/typecheck, 56 frontend tests, 29 Rust tests, debug/release/installer builds and actual catalogue verification pass; 100 photos decode and catalogue checksum stays unchanged. Evidence: `evidence/section-switcher-release.json`, `section-switcher-release.png`.
## Tags Hub box arrangement — 1 October 2026

PASS: full box/preview dragging with before/after markers, automatic Manual order, exact pinned-box placement, Move earlier/later and clear filter restrictions. Seven native checks cover real cross-row pointer drops, final-position insertion, invalid/self drops, filters, accessible actions, full application restart persistence and unchanged original data. Formatting/lint/typecheck, 56 frontend tests, 29 Rust tests and frontend/debug/release/installer builds pass. Read-only production release checks confirm all ten tag boxes are draggable and all 100 photos decode without modifying the user's catalogue or tag order. Evidence: `evidence/tag-order-native.json`, `evidence/tag-order-release.json`, `BUILD_REPORT.md`.
## Tags from portrait profiles — 1 October 2026

PASS: Add Tags opens the existing tag picker, preselects current tags and returns to the refreshed profile after Apply. Five native checks cover adding/removing, creation, cancellation/Escape, removing active-collection membership and reload persistence while preserving other records. All nine existing profile checks, 56 frontend tests, 29 Rust tests, formatting/lint/typecheck and frontend/debug/release/installer builds pass. Read-only release verification in the normal user context checks profile pickers in the main gallery and all ten themed collections; all 100 photos decode and original catalogue/tag checksums remain unchanged. Evidence: `evidence/profile-tags-native.json`, `evidence/profile-tags-release.json`, `BUILD_REPORT.md`.
## Add Portrait context menu — 1 October 2026

PASS: toolbar size slider/label and gold add button removed; Add Portrait available on portrait and empty-column right clicks and section menus. Five native menu checks verify correct original-column selection, six actual isolated additions, unchanged originals/memberships, focused/no-result views, keyboard/cancel behavior and two desktop sizes. Five updated wheel checks verify resizing, ordinary scrolling, bounds and restart persistence without the slider. Formatting/lint/typecheck, 56 frontend tests, 29 Rust tests, debug/release and installer builds pass. The offline normal-Explorer release check verifies menus without saving user records, all ten themed profile pages, all 100 decoded photos and unchanged catalogue/tag data. Evidence: `evidence/add-menu-native.json`, `add-menu-release.json`, `wheel-size-native.json` and `BUILD_REPORT.md`.

## Portrait profiles — 1 October 2026

PASS: single-click profiles show the existing photo, Woodford Bourne name and all assigned tags. Clickable tags navigate to existing collections, preserving the Room return origin. Nine native checks cover the original catalogue and every theme, full membership display, Enter/Space/Tab/Escape behavior, focus/scroll restoration, double-click and folder-icon opening, rapid navigation, editing modes, missing/broken images, desktop sizing and preservation. Five new timing/race unit tests include browser-generated focus scrolling, which must not cancel a profile click. The single-click delay comes from Windows; existing file operations remain unchanged.

Formatting, lint, typecheck, **56 frontend tests**, **29 Rust tests**, Clippy, frontend/debug/release builds and installer packaging pass. **55 existing native checks** pass: core portraits 20, Room 7, Photo Installation 10, Name Editing 10 and Folder Linking 8. Final Explorer-context release verification opened profiles in the main gallery and all ten real collections offline, decoded all 100 photos, preserved the entire tag snapshot and matched original catalogue checksums. Evidence: `evidence/profile-native.json`, `profile-portrait-regression.json`, `profile-release.json`, `profile-release-popup.png`, and `BUILD_REPORT.md`.

## Room navigation — 1 October 2026

PASS: seven native checks cover the empty Room, all ten saved-theme doorways and accurate membership counts, keyboard entry, search and no-results recovery, retained search on return, Room/Tags/Portraits/Customise routes, full catalogue preservation, three desktop sizes, and a saved rename/theme change retaining its destination ID. Formatting, lint, typecheck, 51 frontend tests, 29 Rust tests, frontend/native debug builds and release executable/NSIS packaging pass. The existing six layout and seven category checks pass again. Evidence: `evidence/room-native.json`, `room-1180.png`, `room-1440.png`, `room-1920.png`.

Normal Explorer-context release verification is offline and read-only: all ten existing 15-person collections open from Room and return correctly, all 100 original photos decode, schema remains version 4, the full tag snapshot is unchanged, and original portrait/section/settings checksums match. Evidence: `evidence/room-release.json`, `room-release.png`. No migration or production data insertion is part of this feature.

## Tags and themed collections — 1 October 2026

Implementation followed the requested five phases: functional foundation; reusable engine; five contrasting themes; remaining five; theme editor and management polish. Native evidence is in `evidence/tags-foundation.json`, `tags-five.json`, `tags-all.json`, and `tags-polish.json`. The final isolated 10,000-record run has **17 passing checks**. Frontend tests: **51 passed**; Rust: **29 passed**; formatting/typecheck/lint/Clippy passed.

| Requested scenario | Evidence / result |
| --- | --- |
| 1–4: one tag, 10+ tags/person, 100+ people/tag, every column | PASS: 12 memberships on one person; a 120-person tag with 40 from each original column; backend atomicity tests. |
| 5: empty collection | PASS: preserved Hub card and themed empty view, Assign people / Edit tag / Change theme. |
| 6–7: rename/delete heavily used tag | PASS: backend 120-person rename/merge/delete test compares original rows; native rename preserves stable ID and 119 remaining memberships. |
| 8: rapid theme switching | PASS: 20 repeated switches across the first five themes; correct styles/counts; bounded DOM nodes, listeners and collected JS heap; no page errors. |
| 9: restart | PASS: native full restart compares complete tag snapshot and saved preferences, including custom presets, overrides, pins/order. |
| 10: per-tag isolation | PASS: custom changes leave sibling base-theme tag unchanged; cancel writes no changes. |
| 11–12: one record across collections / remove one membership | PASS: shared original IDs; removal changes only the selected tag; unrelated memberships remain. |
| 13: original columns unchanged | PASS: original portrait-row comparisons around bulk, merge, delete and manual tag reorder. |
| 14: linked folder from tag page | PASS: real Windows folder action updates last-opened timestamp; sentinel file remains byte-for-byte intact. Name Editing Mode also updates the original person. |
| 15: resize every theme | PASS: all ten presets at three desktop widths, no horizontal overflow and usable scrolling area; screenshots visually inspected. |

Additional checks cover Hub creation/search, source-column filters, custom theme copy/reset/save-as-preset, empty tag duplication, destructive confirmations, bulk selection, pinning, drag order and a 10,000-member virtualized page with fewer than 150 mounted cards. Two refresh-race unit tests prevent older loads from overwriting new preferences or newer catalogue results. Membership replacement preserves existing per-tag order.


Final release: optimized executable and NSIS installer built successfully. All **97 legacy native checks** passed. Normal-Explorer offline verification upgraded the real catalogue from schema 3 to 4 with a pre-migration backup; decoded all 100 existing images; preserved Blush focus, 72 px size, and the exact original portrait/section/settings checksum. The Hub starts empty with ten presets available. No production tags or memberships were created. Evidence: `evidence/tags-validation.json`, `tags-release.json`, `tags-release.png`, `tags-release-hub.png`. Clean-machine installation and a physical reboot remain untested.


Section switcher (previous release): the All / Blush / Powder / Cream control now matches the supplied lavender pill reference, using its sampled `#D7CDE3` track and `#FFF7FF` selected fill. The four tabs remain equal and the control caps at 614 px within the middle header column. All 43 frontend and 23 Rust tests, 6 native layout checks, 7 native category checks, the debug build, optimized executable and NSIS installer passed. The offline normal-Explorer release check confirmed the CSS geometry and labels in the user's saved Blush view, decoded all 34 visible Blush thumbnails, found all 100 portrait records and preserved the before/after portrait/section/settings checksum `59b08f85196a46b4320ec0b33f8b980b829b414f56e2274f4bc5b00fef5934f9`. Evidence: `evidence/section-switcher-release.json`, `evidence/section-switcher-release.png`, updated native screenshots and `BUILD_REPORT.md`.

Ctrl + wheel portrait size (previous release): 2 focused frontend tests, 5 new isolated native Windows checks, 43 frontend tests total and 23 Rust tests pass. The shortcut changes the existing portrait-size setting in 4 px steps within its 72–160 px range, reflects the new value on the slider and persists it after restart. Ordinary wheel scrolling still moves the current section. Existing 20 portrait, 7 category and 6 layout native regressions passed. The optimized executable and NSIS installer built successfully. The release check launched offline through normal Explorer context, decoded all 100 existing thumbnails and confirmed that the user's 76 px size and portrait/section/settings checksum `499e6067b512dd26ec6fc0117e6054040ed5fcff08faf4299518975993b37cff` stayed unchanged. Evidence: `evidence/wheel-size-native.json`, `evidence/wheel-size-release.json`, `evidence/wheel-size-focus.png` and the current `BUILD_REPORT.md` section.

Folder Linking Mode (previous release): 8 new isolated Windows integration checks, 41 frontend tests, 23 Rust tests, Clippy, native development build, optimized executable and NSIS installer passed. The third toggle activates a green hover cue and native Windows folder picker for portraits and Boards. The isolated native test selected Unicode and apostrophe paths, cancelled a picker, relinked an existing card, rejected stale/deleted links, retained all other data and user files, checked both layouts at 1180×720, 1366×768 and 1920×1080, and confirmed restart persistence. All 84 existing native checks passed again (10 Photo Installation, 10 Name Editing, 12 crop, 20 portrait, 9 Boards, 7 categories, 10 Customise and 6 layout). The normal Explorer-context release check was offline and read-only for folder links: the third switch and hover passed, all 100 existing thumbnails decoded, the saved 76 px density remained, and the before/after portrait/section/settings checksum matched `499e6067b512dd26ec6fc0117e6054040ed5fcff08faf4299518975993b37cff`. Evidence: `evidence/folder-linking-native.json`, `evidence/folder-linking-release.json`, `evidence/folder-linking-release-active.png` and the current `BUILD_REPORT.md` section.

Name Editing Mode (previous release): 10 new isolated Windows integration checks, 37 frontend tests, 22 Rust tests, Clippy, development/release builds and NSIS packaging pass. Its switch sits directly below Photo Installation Mode on Portraits and Boards. Hovering a name turns it red, focuses and selects the text for immediate typing; Enter saves and Escape cancels. Valid drafts save on blur/navigation/virtualized unmount. Stable target IDs, search/dialog isolation, Unicode and IME handling, validation, SQLite write-failure retry, board display-title/full-name separation and full restart persistence are covered. All 74 existing native regression checks passed again (10 Photo Installation, 12 crop, 20 portrait, 9 Boards, 7 categories, 10 Customise and 6 layout). The final optimized executable passed offline verification through normal Explorer context: both toggle placement and red hover worked, all 100 existing images decoded, bundled fonts and the saved 76 px density were retained, and the portrait/section/settings checksum remained unchanged. No user record was renamed by this final release check. Evidence: `evidence/name-editing-native.json`, `evidence/name-editing-portrait-regression.json`, `evidence/name-editing-release.json`, `evidence/name-editing-release-active.png` and the current `BUILD_REPORT.md` section.

Photo Installation Mode: 10 new isolated Windows integration checks, 32 frontend tests, 20 Rust tests, Clippy, development/release builds and NSIS packaging pass. Actual bitmap/PNG clipboard images install into hovered portrait thumbnails and board covers, including empty slots and virtualized/focused grids. Async target capture, repeat/busy guards, text/dialog isolation, invalid-image recovery, file cleanup and restart persistence are covered. All 64 existing native regression checks passed again (12 crop, 20 portrait, 9 Boards, 7 categories, 10 Customise and 6 layout). The final release was launched through normal Explorer context offline: the mode toggle/highlight/Escape worked, all 100 existing images decoded, and the portrait/section/settings checksum remained unchanged. Clipboard installation tests used only the isolated catalogue. Evidence: `evidence/photo-installation-native.json`, `evidence/photo-installation-portrait-regression.json`, `evidence/photo-installation-release.json`, and the current `BUILD_REPORT.md` section.

Latest crop editor: 12 isolated native workflow checks, 20 frontend tests, 18 Rust tests, the 20 portrait regressions, 9 Boards checks and 6 layout checks pass. Actual Windows bitmap/PNG clipboard paste and native image-picker selection are verified. The popup supports nondestructive crop editing, exact shared framing, source retention, parent-form drafts, write-failure recovery and restart persistence. The optimized release was verified offline against the normal Windows catalogue: all 100 thumbnails decoded and every original portrait/section/settings row checksum stayed unchanged, including the user's current 84 px density. See `evidence/crop-native.json`, `evidence/crop-portrait-regression.json`, `evidence/crop-release.json` and the current `BUILD_REPORT.md` section. This new native picker round trip supersedes the earlier image-picker limitation below for this workflow; clean-machine installation and a physical Explorer file drag remain unverified.

Boards extension: nine new native integration checks and all twenty existing portrait regressions passed. Migration backup and preservation, separate full names/display titles, safe board deletion, cover-cache preservation, sorting and virtualization are covered by 13 frontend / 14 Rust tests in total. Production release verification confirmed 100 decoded portrait thumbnails, unchanged original table-row checksums, and an empty additional Boards page. See the latest `BUILD_REPORT.md` section and `evidence/boards-*.json`. Local pastel cover placeholders are supplied because the reference's original text-free photographs are unavailable.

Latest redesign update: the user's newer attached reference supersedes the original visual colours below. The current presentation uses Blush `#FEE7EF`, Powder `#D8EEFE`, Cream `#FDEECA`, an off-white header and square thumbnails. Stored default swatches are preserved and mapped only for display. The 20 native regressions passed again at both 1,000 and 10,000 records, plus six redesign-specific native checks. Final release verification decoded all 100 production thumbnails offline and confirmed an identical checksum of every portrait, section and setting row before and after launch. See `evidence/redesign-native.json`, `evidence/redesign-regression-1000.json`, `evidence/redesign-regression-10000.json`, `evidence/redesign-release.json` and the latest section of `BUILD_REPORT.md`. Picker and clean-machine installation boundaries below still apply.

All 64 checklist items have passing unit, native integration, visual inspection, or safety-inspection evidence. See the evidence map below. Native picker interaction limits are recorded separately; these results do not claim a complete manually operated image-picker round trip.

## Launch and persistence

- [x] App launches without internet.
- [x] App opens to three pastel sections.
- [x] Three default sections are seeded only once.
- [x] Added portrait persists after restart.
- [x] Renamed section persists after restart.
- [x] Portrait size persists after restart.

## Visual

- [x] Main heading reads `ORGANISATION`.
- [x] Heading is centered and gold.
- [x] Blush is approximately `#FAE0EE`.
- [x] Powder is approximately `#E3EBF1`.
- [x] Third section is soft cream.
- [x] Portrait names appear beneath thumbnails.
- [x] Controls do not visually dominate the catalogue.
- [x] Reference image remains recognizably the design ancestor.

## Three-column / focus behavior

- [x] Three sections appear at once in `ALL`.
- [x] Each column can scroll without forcing the other columns to scroll.
- [x] Focus on Blush fills the content width.
- [x] Focus on Powder fills the content width.
- [x] Focus on Cream fills the content width.
- [x] Returning to `ALL` restores three columns.

## Portrait CRUD

- [x] Add portrait with name only.
- [x] Add portrait with thumbnail.
- [x] Edit name.
- [x] Edit notes.
- [x] Change section.
- [x] Delete card.
- [x] Delete card confirmation explicitly says linked files are not deleted.

## Folder linking

- [x] Link an existing local folder.
- [x] Link a folder on a second drive if present.
- [x] Link a folder containing spaces.
- [x] Link a folder containing Unicode characters.
- [x] Double-click card opens linked folder.
- [x] Folder action opens linked folder.
- [x] Copy path produces correct path.
- [x] A non-linked card offers Link Folder.
- [x] A missing linked folder shows unavailable state.
- [x] Relink repairs the card.
- [x] Deleting the portrait card leaves linked folder and files untouched.

## Thumbnail safety

- [x] Selecting thumbnail does not modify original.
- [x] Moving/deleting original selected image does not break the app-owned thumbnail.
- [x] Replacing thumbnail works.
- [x] Invalid image produces a friendly error.
- [x] Missing thumbnail uses a clean placeholder.

## Drag and ordering

- [x] Reorder inside Blush.
- [x] Reorder inside Powder.
- [x] Reorder inside Cream.
- [x] Move a portrait between sections.
- [x] Order persists after restart.
- [x] Search/filter does not corrupt stored order.

## Search

- [x] Search finds portrait by partial name.
- [x] Search is case-insensitive.
- [x] Clearing search restores catalogue.
- [x] No-result state is clean.

## Scale / stability

- [x] Development fixture can create 1,000 fake portraits.
- [x] Scrolling remains responsive with 1,000 records.
- [x] Repeated switching between All/Focus does not leak/crash.
- [x] Disconnecting an external drive does not prevent app launch.
- [x] Missing paths do not block unrelated cards.
- [x] Release build succeeds.

## Safety inspection

- [x] No code path deletes linked user folders.
- [x] No user path is concatenated into a shell command.
- [x] No remote web content is loaded in the app.
- [x] No telemetry/network dependency is required.
- [x] Tauri permissions are no broader than necessary.

## Evidence map

| Checklist group | Evidence |
| --- | --- |
| Launch and persistence | `evidence/native-1000.json`, `evidence/native-10000.json`: native launch, seed count, settings, restart checks. `evidence/native-edge.json`: optimized release starts offline with an empty production catalogue; disconnected-path startup. |
| Visual | Direct comparison of `reference/organisation-reference.png` with `evidence/catalogue.png`, `evidence/focus.png`, and both density screenshots. Locally bundled fonts, centred gold heading, exact pastel tokens, quiet controls and names below thumbnails. |
| Three-column/focus | Native suite checks three regions, full content width for each focus view, All restoration and independent scroll offsets. |
| Portrait CRUD | Native add/edit/cancel flows; real IPC thumbnail-add and delete operations; Rust CRUD/restart test; React selection and exact deletion-safety wording test. |
| Folder linking | Native API and UI tests: local C: test folder, existing D: root, spaces, Unicode, apostrophe, >260-character path, double-click, folder button, exact clipboard value, missing drive, relink, preserved sentinel file after deletion. Visible no-link/relink controls verified by React tests. |
| Thumbnail safety | Native import/render/replacement test, invalid-image rejection without changing the record, source bytes comparison, source deletion, missing-cache fallback and owned-file cleanup; Rust decode/bounds/path-containment tests. |
| Drag and ordering | Native drag gestures inside all three sections and across sections; actual transactional reorder commands, restart persistence, search disabling drag; Rust rollback/order tests ensure hidden neighbours are preserved. |
| Search | Native partial mixed-case name and notes queries, clear and no-results checks. |
| Scale/stability | Entire native suite runs at 1,000 and 10,000 records. 10,000-row measurement: 69 mounted cards, 60 scroll frames, median 16.6 ms, p95 17.8 ms. Rapid All/Focus switching passes. Missing-drive startup is simulated with Z:; no physical device is disconnected. |
| Safety | `evidence/SAFETY_REVIEW.md`, source inspection, minimal capability file, parameterized SQL, no user-path command concatenation, production-only owned JPEG deletion guard, offline release smoke. |

## Test boundaries

Fit on Screen update, 6 October 2026: all eight checks in `evidence/fit-screen-native.json` pass with an isolated 1,000-portrait Windows catalogue. Fit restores catalogue scale 1 (72 px baseline), canvas origin and all column offsets through portrait/category/column/board/thumbnail-editor/background menus, exits Zoom tool, retains focused category/search/Zen and persists after full restart. Cancel and native editable-text context menus preserve existing behavior. Portraits, categories and the separate test board remain unchanged. The menu screenshot was inspected. Two added frontend interaction tests cover view restoration, retained focus/search, cancellation, keyboard access and editable text. Formatting, lint, TypeScript, 93 frontend tests, 41 Rust tests, frontend/development builds and the existing extended pan/grid native checks pass. Build report records final release and thumbnail-editor regression details.

Clothes Atelier grid update, 6 October 2026: copied the current stationary 25% blue-grey/48 px grid specification from `C:\Codex\Clothes Atelier\src\styles\editorial-gallery.css` into ORGANISATION's gallery background. The extended native runway test now also measures both gradient layers at alpha 0.25, verifies unchanged grid spacing/position during pan, momentum, zoom, Reset, navigation and Zen, and confirms the grid is absent from header/sidebar/footer/column backgrounds. All ten native checks pass with 1,000 isolated fixture portraits and zero page errors. `evidence/canvas-grid-native.png` was visually inspected. Formatting, lint, TypeScript, 91 frontend tests, 41 Rust tests and the native development build pass. This change does not modify Clothes Atelier or the production catalogue. Release artifact details are recorded in the dated BUILD_REPORT entry.

Extra canvas-space update, 6 October 2026: all eight checks in `evidence/pan-runway-native.json` pass against the compiled Windows debug app with an isolated 1,000-portrait catalogue. The visible plane starts aligned; two viewport lengths of space surround every edge. Actual Space throws coast into the top/left margins, retain thumbnail grid positions, and move beyond the last compact row. Independent wheel scrolling, zoom anchors, new right/bottom limits, Reset view, Room return and Focus/Zen pass. Existing native momentum, controls, scrubby zoom, reset and category-deletion regression checks also pass. The screenshot `evidence/pan-runway-native.png` was inspected. Formatting, lint, typecheck, 91 frontend tests, 41 Rust tests, frontend/development builds and the optimized release build pass. The delivered executable checksum matches the release source; the production catalogue was not opened for this update's tests. See the dated BUILD_REPORT entry for artifact details and the finite-boundary limitation.

- Reports exercise the compiled Windows Tauri/WebView2 application and its real SQLite repository, not a browser mock.
- A fresh isolated test catalogue is used for each native suite. Regression seed data is not installed into the production catalogue. After initial acceptance, the user's separate request authorized 100 production photo placeholders. The corrected release embeds them and initializes an empty catalogue once. `evidence/demo-user-first-launch.json` verifies a real Explorer-context launch, an initially empty normal Windows catalogue, 100 automatically initialized records and 100 decoded offline thumbnails. The older `evidence/demo-import.json` covers only the separate Codex-redirected catalogue.
- Missing-drive behaviour uses an unavailable drive-letter path. Physical unplug/replug was not performed on user devices.
- Native folder and image pickers were observed. Folder cancellation returned to the form. The Windows automation helper could not reliably target the owned image-dialog controls; a complete image-picker selection/cancel round trip remains a manual verification limit. See `evidence/NATIVE_PICKERS.md`. Real image import/render/preservation/replacement operations all pass.
- Performance figures are observations on this Windows host, not guarantees for every machine or every image collection.
- The installer is built but has not been installed/uninstalled on a separate clean Windows machine. The optimized release executable was launched and tested offline on this host.
