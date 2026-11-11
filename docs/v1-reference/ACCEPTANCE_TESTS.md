# Acceptance Tests

All MVP items must pass.

## Director’s Desk (30 October 2026)

- [x] A separate desktop workspace creates/reopens/renames/duplicates project boards, with a bounded searchable visual portrait library.
- [x] Portrait items resolve current shared names/photos; profile opening, native folder actions and unavailable-reference handling preserve catalogue data.
- [x] Real dragging, resizing, multi-selection, movable groups, property editing, notes, swatches and labelled endpoint connections save locally.
- [x] Existing active Notes can be copied with checklist marks; their source records remain unchanged.
- [x] Space hand pan, pointer-anchored zoom, Fit and presentation preserve object positions. Modal focus isolates background controls, and Presentation blocks destructive/history shortcuts and restores fullscreen state on Escape.
- [x] Whole-composition PNG/PDF exports include the board independent of current camera; existing destination files remain unchanged and unavailable pictures are reported.
- [x] Typed Delete plus a separate confirmation protects item/connection/board removal. Item removal is undoable; deleting a board first creates a verified safety backup and rechecks its revision without deleting portraits or user files.
- [x] Independent Undo/Redo survives a process restart. Portable Replace/Merge into different roots preserves board IDs, portrait references and history-only managed images; repeated Merge retains existing boards.
- [x] Unit/Rust validation and rejected-save checks, isolated Windows interaction tests, compact Dark Mode, existing selection/deletion/notes/row-layout/catalogue regressions and optimized release build pass.
## Keep-style Notes from Collage Atelier (29 October 2026)

- [x] Separate Notes entry opens the ported coloured-card board while Feedback notes stay accessible and unchanged.
- [x] Notes support title/body, checklists, labels, pinning, grid/list, search, duplicate, archive and Trash/restore.
- [x] Autosave retains failed drafts for retry; conflicting recovered drafts become separate copies. Application close flushes the active editor.
- [x] Trash and permanent removal use the existing typed Delete and confirmation flow; native permanent deletion requires the reviewed revision in Trash.
- [x] Validated local SQLite storage preserves notes through portable backup Replace and adds missing notes through Merge, preserving existing IDs.
- [x] Native offline UI checks cover note creation, editing, organisation, safety, backup restore and compact Dark Mode. Existing selection/deletion, Dark Mode and Catalogue tools regressions pass.

## Separate laptop edition and three-column round trip (28 October 2026)

- [x] A separate laptop feature/configuration uses its own application identifier, starts empty and keeps three category slots visible; focus/advanced destinations are absent and category deletion is disabled.
- [x] The laptop opens with a framed view and supports real portrait name editing, drag reordering, cross-category moves, PNG filename import and independently saved row counts.
- [x] Desktop export → laptop arrangement import → laptop export → desktop targeted import preserves stable IDs, portable photo bytes, names, category/order and fixed row counts.
- [x] Matching desktop folder links, notes, named links/reviews and other details are preserved; desktop-only portraits remain after the incoming order. Repeated imports do not duplicate portrait IDs.
- [x] Safety backups precede imports. Missing/unsafe photos, invalid row preferences, missing category slots, corrupted archives and trashed-ID conflicts fail safely. Failed imports remove only their unused managed copies and preserve source files.
- [x] Imported names/photos/order survive a full process restart; linked sentinel contents remain unchanged. Portrait changes are undoable/redoable; settings retain their separate persistence semantics.

## Full-width category focus (28 October 2026)

- [x] Opening a category starts at 100% zoom with Auto photos per row and 32px outer margins; portraits fill the category horizontally with even inner insets.
- [x] Each category has independent focus/overview row preferences. Focus defaults to Auto; manual focus counts and Auto persist without overwriting overview counts.
- [x] Sparse categories spread existing photos across a wide row through even gaps without increasing thumbnail size. Single/empty categories remain safe.
- [x] Window resizing and Zen mode recalculate automatic rows while retaining the camera origin; the temporary browser scroll clamp cannot shift the category off-centre.
- [x] Zoom keeps its established fixed layout. Returning to All restores overview counts; shared pan/scrollbars, Reset, Navigator, drag insertion, grouped selection/deletion and Dark Mode regressions pass.
- [x] Native settings reject invalid focus counts atomically and preserve portraits, photo paths and folder metadata across restart. Frontend checks, Rust tests/format/Clippy and Windows builds pass.

## Typed Delete check and separate confirmation (28 October 2026)

- [x] Protected deletion first opens a typing dialog; empty, wrong-case, padded and incorrect text cannot continue, including forced form submission.
- [x] Exact `Delete` opens a separate final confirmation without invoking deletion. Single and selected/group portrait deletion complete only after the final action.
- [x] Cancel/Escape/close leave data intact; reopening clears the word and requires the typing check again.
- [x] Existing Delete all password, acknowledgement, frozen scope, safety-backup failures, recovery and restart behavior remain enforced after the new first step.
- [x] Populated category deletion retains its destination/count checks; bulk/merge/permanent recovery paths retain data safety and Undo behavior after the word check.
- [x] Studio deletion dialogs do not submit surrounding project forms; unsaved project edits do not commit from typing/continuing/deleting. Tag deletion preserves portrait records.
- [x] Existing group dragging, Space pan, zoom/virtual selection, red photo cues and Dark Mode regression checks pass; linked-folder sentinel files stay unchanged.

## Drag selection and group actions (28 October 2026)

- [x] Empty-canvas mouse dragging starts selection without a mode switch; Ctrl-click/range/additive rectangle behavior remains available, and selected cards remain draggable.
- [x] Real mouse group drops preserve ordered selection within and across categories; one Undo restores the whole move and keeps photo/folder data intact.
- [x] The action bar, cursor-adjacent group menu and Delete key expose selection-only actions; editing fields do not trigger deletion, and confirmation Cancel preserves all records.
- [x] Confirmed group deletion uses Recently Deleted and one Undo; linked-folder sentinel/source files remain unchanged.
- [x] Selection follows zoom and edge scrolling across virtual rows; cancellation restores the previous selection, and Space hand-pan does not start a selection box.
- [x] Manual themed-collection group reordering changes no category order; Dark Mode controls remain readable and notices do not cover the action bar.
- [x] Invalid/stale/duplicate move inputs fail atomically; grouped move Undo/Redo survives restart. Frontend checks, native tests, formatting, Clippy and desktop builds pass.

## Unlinked portrait cue (28 October 2026)

- [x] A portrait with neither a default folder nor a named profile folder link shows a 1px red photo border and inward-fading red gradients on both sides.
- [x] Linked portraits, including stored unavailable/disconnected folders, retain their established appearance/status; named profile links count as linked.
- [x] Removing the final named link brings the cue back in the open gallery; saved default links remove it. No photo bytes or user-folder contents change.
- [x] The cue works in Light/Dark galleries, themed collections and Studio portrait rosters; hover/selection, context actions and drag insertion remain functional.
- [x] The overlay ignores pointer events, sits above photo tinting and below action buttons, and follows the existing thumbnail corner radius.

## Full Studio upgrade (27 October 2026)

- [x] Albums retain separate original/preview/crop data; cover changes and current-cover crop edits update the shared thumbnail while preserving names, notes and links.
- [x] Named folder links choose/open safely, retain previous default references and never mutate user files; relative/traversal inputs cannot enter cleanup.
- [x] Global and project ratings/decisions stay independent; review shortcuts, quick tags, auto-advance and text-input protection work.
- [x] Project memberships/order/notes persist; Smart Room counts/results update from current rules and appear in Room.
- [x] CSV mapping/acknowledged preview preserves unmapped data and photos, accepts Unicode/multiline fields, rejects malformed/conflicting rows and commits/undoes atomically.
- [x] Inbox preview flags exact stored-photo matches and invalid files; completed entries survive retry/restart without duplicate creation; sources remain unchanged.
- [x] Offline colour indexing/reference colour and ranked results work without face processing; stale image references are excluded.
- [x] Storage review protects current/album/recovery images and user paths; only old unused managed media can be cleaned. Full backup verification records its last successful time.
- [x] Trash, full backup replacement and merge into a different catalogue preserve workflow data and rewrite owned album paths; repeated merge does not duplicate stable records.
- [x] New main-page command search and all Studio panels remain usable with Light/Dark and minimum-size scrolling. Frontend/Rust checks and Windows builds pass.

## Navigator, portrait review and sidebar controls (26 October 2026)

- [x] Navigator click/drag and keyboard input move the existing virtualized camera without changing zoom, rows or records. Grabbing inside the viewport outline does not jump; SVG letterboxing maps correctly.
- [x] Navigator size and show/hide controls persist; All/Focus/Zen use the same camera and both interface themes remain readable.
- [x] Review prefers a real stored original, labels legacy thumbnail previews, handles missing/broken photos, ignores stale async results and provides Previous/Next/Home/End navigation.
- [x] Header, portrait context menu and profile open review at the expected portrait. Collection review uses its current local search/sort scope.
- [x] Fullscreen entry/exit and review close restore the previous window/canvas state without editing images, crops, names, tags or folder links.
- [x] Sidebar edge drag, keyboard bounds, Escape cancellation and double-click default work; width/collapse persist across a full process restart.
- [x] Collapsing frees canvas space, keeps a visible expand control and retains exact sidebar/canvas top alignment. Expanded controls remain usable at 1180×720 in Light/Dark.
- [x] Existing Reset framing, scrub zoom, portrait drag insertion and Dark Mode native suites pass. Frontend/Rust checks and optimized Windows release build pass; tests use separate catalogue data.

## Portrait drag insertion animation (23 October 2026)

- [x] Dragging into a gap smoothly nudges its two neighbours apart and displays the insertion marker; saved order stays unchanged until drop.
- [x] Both card halves and the space between cards map to stable boundaries while zoomed. Neighbours do not overlap, and permanent row/column layout stays fixed.
- [x] Real mouse drop inserts at the previewed position and survives reload. Escape, drag end, blur and leaving clear previews without reordering.
- [x] Wrapped rows, self/no-op slots, cross-category moves, Light/Dark and reduced motion work correctly; search, selection and Zoom still block reordering.
- [x] Manual collection preview/drop reorders membership without changing source-category order. Portrait photo/name/folder/notes metadata stays intact.

## Optional Dark Mode (23 October 2026)

- [x] Sidebar Dark mode switch and Customise Light/Dark choices update the UI immediately and save locally.
- [x] Existing catalogues remain Light by default; invalid stored values fall back safely. Native validation rejects invalid writes atomically.
- [x] Dark uses Photoshop-like charcoal/grey surfaces, readable labels/controls, menus, profiles, pickers and dark shared canvas scrollbars.
- [x] Saved column colours stay exact; dark presentation uses restrained tints and Light restores the originals. Photos/crops/effects, Room artwork and collection themes remain intact.
- [x] All main pages, 1180×720, Momentum controls, Reset and zoom remain usable. Restart remembers Dark. Theme-only changes leave portrait/category records untouched.

## Reset View fits and centres the roster (23 October 2026)

- [x] Reset stops movement, exits the Zoom tool and fits the entire 90-portrait fixture, centring the visible column group with at least 32 px per edge and equal opposing margins.
- [x] Repeat Reset is idempotent; enlarged/panned views, uneven 3/5/7 and narrow 1/1/1 rows, All/Focus, Zen, empty search and 1180×720 / 1920×1080 windows refit correctly.
- [x] Row counts and all portrait/category records remain unchanged. The whole plane scales without photo/grid reflow.
- [x] Wheel/scrub zoom continues from a below-100% overview; native settings accept and persist integer camera sizes 1–1600, rejecting zero, fractional and excessive values.
- [x] Saved main views restore centred framing and low zoom. Original-zoom Fit on Screen retains its legacy action and frame, including menu/restart checks.
- [x] Frontend geometry/lifecycle tests, Rust tests, Clippy, debug desktop build and optimized release build pass. Native reset and interaction suites run in isolated catalogues; live data remains unchanged.

Evidence: `reset-frame-native.json`, `reset-frame-native.png`, `reset-frame-*.log` and latest `BUILD_REPORT.md`. This supersedes the older Reset-only-pan / fixed 144 px Reset-frame requirements below; the legacy Fit on Screen requirements remain in effect.

## Bounded surrounding canvas (23 October 2026)

- [x] Extra pan allowance is at most one 48 px grid square per edge, replacing two viewport lengths / minimum 800 px. The existing 144 px home frame is retained.
- [x] The native scroll extents bound all four edges at 72, 240 and 1600 portrait size. Surrounding travel stays in screen pixels instead of expanding with zoom.
- [x] Actual Space throws stop at the native boundary, reverse cleanly and leave all inner column offsets at zero. Zooming out clamps the old pan position to the new field.
- [x] Final virtualized rows remain reachable without rendering all 1,000 fixture cards. Empty search, Focus/Zen and narrow manual rows retain bounded travel.
- [x] Reset restores the exact three-square home frame at minimum and large windows, even when the roster is narrower than the viewport.
- [x] Existing scrollbar, row-count/size, anchored scrub zoom, cursor-menu and Fit/menu/restart native suites pass. All fixture portrait/category records are preserved; zero page errors.

Evidence: `canvas-bounds-native.json` (8 checks) plus the five existing native reports (40 checks), `canvas-bounds-frontend.log` (138 tests), desktop build logs and `canvas-bounds-native.png` in `evidence/`. This policy supersedes the historical extra-canvas-space allowance below. Full implementation/build scope is in the latest `BUILD_REPORT.md` entry.

## Catalogue tools (20 October 2026)

- [x] Undo/Redo persists across restart; photo replacement and reviewed bulk operations recover as whole batches. Text-field Undo stays native. History retention and expiry are tested.
- [x] Portrait deletion retains recovery data and managed photos for 30 days. Restore into a different category retains links, tags and custom values. Reviewed permanent purge leaves linked/source files unchanged.
- [x] Ctrl/Shift/range, visible rectangle selection and Ctrl+A work with virtualization. Bulk actions require concrete review, validate typed values and roll back invalid/stale batches.
- [x] Combined filters, custom-field search and saved filters work without reordering data.
- [x] Folder checks and reviewed parent-root repair preserve folder contents, reject stale paths and support whole-batch Undo.
- [x] Exact/same-folder and optional visual duplicate scans show reviewable groups. Reviewed merge is recoverable and Undo restores all portraits.
- [x] Saved main and collection views restore query, focus/source/sort, zoom and position.
- [x] Profile fields and persistent shortlist work; comparison decodes two larger photos side by side and offers two-to-four layouts.
- [x] PDF/PNG preview and native file writes work offline, reject overwrite and preserve originals. A 17-page PDF is independently parsed and the first page visually inspected.
- [x] Full backup/replace includes history, Trash, fields, shortlist and views. Unit tests cover cross-root recovery paths, workspace merge, Room background retention/remapping and the version-5 safety-copy migration.
- [x] A 10,000-record catalogue mounts 99 cards in the tested viewport; 10,000-name reviewed edit stays responsive and one Undo restores exact metadata/order. Search remains responsive.
- [x] Existing shared canvas/scrollbars, row count/thumbnail size, anchored right-drag zoom, cursor menus, Fit on Screen and protected scoped Delete all pass their native suites.

Evidence and exact scope: latest `BUILD_REPORT.md`, `catalogue-tools-native.json`, `toolkit-scale-native.json`, canvas/row-count/zoom/menu/Fit/Delete-all reports in `evidence/`. Native checks use isolated debug catalogues. The release is compiled/checksum-verified, without opening live user data or testing a second computer. Historical acceptance entries below retain their original scope.

## Row count independent of portrait size (19 October 2026 correction)

- [x] Changing Photos per row between 1, 3, 5, 7 and 24 at the same view/zoom preserves portrait width, height and row height.
- [x] Different categories with 5 / 7 / 6 columns display the same reference portrait dimensions at the same view. Fewer columns leave spare space; more columns extend their category across the shared canvas.
- [x] Wider rows do not overlap following categories. The 24th card can be reached and rendered through horizontal canvas panning while retaining its size.
- [x] A row-count edit preserves the current zoom/pan and interrupts momentum; Reset and Fit remain available separately.
- [x] Same-size behavior also holds after zooming. Auto, saved choices, validation, Focus/All, Zen, resize, search, navigation and restart remain functional.
- [x] Virtualization stays bounded for 10,000 layout records; lower rows and offscreen horizontal columns remain reachable. All native fixture metadata stays unchanged.

This correction supersedes previous statements that fewer columns enlarge thumbnails or that row-count edits reset pan. Evidence: current `evidence/photos-per-row-native.json` and screenshot, layout/track tests, shared canvas/scrollbar/zoom/menu/Fit regressions.

## Per-category photos per row (19 October 2026)

- [x] Each category heading has a labelled Photos per row number box and an Auto button. Auto displays the current automatic count as a hint; existing catalogues retain their prior automatic density until a choice is made.
- [x] Integers 1–24 apply immediately and save independently for each category. A 5 / 7 / 6 arrangement survives a full application restart.
- [x] Temporary empty, out-of-range or fractional input does not save; blur restores the current count. Focused field wheel input does not accidentally change its value. Native validation rejects invalid batches atomically.
- [x] Auto resets only its own category. Search, Focus/All, Zen, Room return and viewport resizing retain the other choices.
- [x] Zoom and scrubby zoom keep the chosen row counts fixed. Wheel, Space-drag/momentum, canvas scrollbars, Reset and Fit still use the shared canvas.
- [x] The original-zoom heading controls fit inside the categories at 1180×720. Counts 1 and 24 work; dense first rows and bottom rows remain visible and virtualized. Layout unit tests cover 10,000 cards.
- [x] Preference changes return the view to the top without changing zoom or any portrait/category metadata. All 1,000 native fixture records remain unchanged; no page errors.

Evidence: `evidence/photos-per-row-native.json`, `evidence/photos-per-row-native.png`, existing canvas/menu/zoom/Fit native reports, frontend and Rust settings tests. This user-chosen row count supersedes automatic density only for categories with an explicit preference; shared canvas scrolling remains in effect.

## View menu cursor placement (19 October 2026)

- [x] Blank-canvas/header/All right-click opens the View / Fit on Screen menu beside that click, using viewport coordinates.
- [x] A second right-click elsewhere while View is open moves the single menu to the new cursor position.
- [x] Near window edges the menu flips to an available side and remains inside the viewport, including at 1180×720 and after resize.
- [x] Shift+F10/Context Menu anchors View beside the focused control; Enter activates Fit and Escape dismisses it. Text-input native menus remain available.
- [x] Portrait cursor menus and themed collection menus retain placement, actions and focus restoration through zoom/pan.
- [x] Isolated native checks preserve all 1,000 fixture portrait/category records and report zero page errors.

Evidence: `evidence/cursor-menu-native.json`, `evidence/view-menu-cursor-native.png`, `evidence/fit-screen-native.json`.

## Shared scrolling only (19 October 2026)

- [x] At original zoom, wheel over any of the three columns moves the full canvas and all column headings by the same amount; every inner column offset stays zero.
- [x] Original-zoom canvas scrolling reaches the last rows and updates virtualized cards without rendering the full catalogue. PageUp acts on the canvas.
- [x] Native right/bottom scrollbar drags, Space-drag and momentum affect only the outer canvas at original and enlarged zoom.
- [x] Ctrl-wheel and scrubby zoom remain anchored; Reset/Fit restore the shared origin. Focus, Zen, viewport resizing and Room navigation remain functional.
- [x] All three columns show portraits after returning from focus/Zen and invoking Fit, with no empty-column rendering regression.
- [x] Native debug checks preserve all 1,000 fixture portraits and category data with no page errors.

This explicit user request supersedes earlier independent compact-column scrolling acceptance. Evidence: current `canvas-scrollbars-native.json`, `pan-runway-native.json`, `scrubby-zoom-native.json` and `fit-screen-native.json` in `evidence/`.

## Canvas scrollbars (19 October 2026)

- [x] Show one persistent 14 px vertical scrollbar on the right and one horizontal scrollbar at the bottom of the portrait canvas, including Focus and Zen. Individual column bars remain hidden.
- [x] Drag the actual native thumbs on both axes at original and enlarged zoom. Move the complete canvas plane without changing crops, grid column counts or individual column offsets.
- [x] Scrollbar gestures retain native behavior with the Zoom tool enabled or Space held. They do not start a scrub zoom or hand drag.
- [x] Exclude both scrollbar gutters from canvas layout/virtualization dimensions. Keep fitted columns aligned at 1180×720, 1920×1080, and after viewport resizing.
- [x] Lower virtualized rows appear after vertical thumb movement at enlarged zoom. Ctrl-wheel remains anchored after scrollbar movement; Space momentum, Reset view, Fit on Screen and Room return still work.
- [x] Isolated Windows checks report zero page errors and preserve all 1,000 fixture portrait and category records.

Evidence: `evidence/canvas-scrollbars-native.json`, `evidence/canvas-scrollbars-native.png`, plus existing pan/runway and scrubby-zoom native regressions. This request supersedes hidden outer-canvas scrollbars; independent compact-column wheel scrolling is retained.

## Password-protected scoped Delete all (19 October 2026)

- In All view or an empty category/collection, Delete all is unavailable; a selected category and a populated themed collection show a red button.
- Review identifies the category/collection and complete count, including search-hidden portraits; it explains that shared portrait records disappear from other collections too.
- Require acknowledgement and a masked password. Cancel/Escape and incorrect passwords preserve data. The password is not retained between dialogs or restarts.
- Native validation rejects invalid/missing/empty scopes, duplicate IDs and stale exact ID sets, including changes with the same count. A frontend bypass must not bypass the password check.
- A verified full safety backup must succeed before deleting. Failed backup or a failure partway through the transaction must preserve every portrait and image.
- Category deletion preserves category definitions and out-of-scope portraits. Collection deletion targets only that collection's portrait IDs across categories and preserves all collection definitions and unrelated memberships.
- Preserve Boards, Feedback, user source images and linked-folder sentinel bytes. Clean up only unreferenced app-managed copies; retain files shared by surviving records/themes.
- Check minimum-window controls and full process restart. Restore the automatic recovery backup through Backup / Restore and compare recovered metadata and image bytes.

## Category deletion (6 October 2026)

- [x] Category-selector right-click and Shift+F10 offer Delete category; All has no deletion action.
- [x] Confirmation requires choosing a destination for populated categories; empty categories need no destination.
- [x] Cancel/Escape and stale/invalid confirmations leave data unchanged.
- [x] Deletion preserves all portraits, photos/crops, tag membership, names, notes and linked files; moves append in source order.
- [x] Deleted tabs/columns remain removed after restart; focused deletion returns to All.
- [x] Remaining one/two categories fill the canvas; last-category deletion is disabled and rejected natively.
- [x] Rename, Settings, Customise, zoom, hand panning and Reset view remain functional with fewer categories.
- [x] Backup merge supports fewer categories and does not recreate a deleted category or duplicate existing portraits.

Evidence: `evidence/delete-category-native.json`, `evidence/delete-category-dialog.png`, frontend confirmation tests and native repository/backup tests. This explicit user request supersedes the original fixed three-category requirement after a deletion.

## Momentum Pan controls (6 October 2026)

- [x] A compact non-modal panel opens beside Zoom and Reset view, also in Zen, while the canvas remains usable.
- [x] Independent Throw speed, Deceleration and Maximum speed sliders apply immediately; Momentum Off retains ordinary hand dragging.
- [x] Precise, Balanced and Long Glide presets produce distinct glide distances; individual edits show Custom.
- [x] Settings save automatically and survive a full native process restart; Reset defaults restores the previous feel.
- [x] Escape closes the panel and restores its opener before exiting Zen; navigation closes the panel.
- [x] The panel fits 1180×720, 1440×900 and 1920×1080; keyboard sliders work and portrait/category snapshots are preserved.
- [x] Existing momentum, scrubby zoom and Reset view native regressions pass.

Evidence: `evidence/momentum-panel-native.json`, `evidence/momentum-panel-native.png`, `evidence/pan-momentum-native.json`, `evidence/scrubby-zoom-native.json`, `evidence/reset-view-native.json`.

## Per-portrait photo colour controls (5 October 2026)

- [x] The Adjust Thumbnail Photo editor has independent Hue, Saturation and Brightness sliders with neutral defaults and a live workspace/thumbnail preview.
- [x] Saving a crop stores the adjustments for that portrait and produces pixels matching the live preview; reopening restores the values.
- [x] Existing saved crops without colour fields reopen with neutral colour; invalid values are rejected, and Reset colour does not reset the crop.
- [x] Cancel leaves the portrait untouched, the preserved source image remains available, and Done stays visible at 1180×720 with Windows display scaling.

Evidence: `evidence/crop-native.json` and `evidence/crop-1180-1.5.png`.

## Whole-page portrait zoom (5 October 2026)

- [x] In All view, Ctrl + wheel scales Blush, Powder and Cream panels, their headings and the gaps between panels by the same factor as the portraits and names.
- [x] Panels retain their relative positions like a flat image; portraits remain in their assigned rows and columns. The pointer remains over the enlarged image where the canvas can scroll.
- [x] Space + drag pans the scaled page on both axes, with open-hand and closed-fist cursor states.
- [x] At the 72 px fit size, ordinary column scrolling remains independent. Focus, Zen Mode, saved zoom, and deep-catalogue virtualization continue to work.

Evidence: `evidence/zoom-pan-native.json`, `evidence/whole-canvas-zoom.png`, and the read-only `evidence/release-smoke.json`.

## Fixed portrait-grid zoom (5 October 2026)

- [x] Ctrl + wheel enlarges or shrinks portraits without moving any portrait to a different row or column in the current All or focused category view.
- [x] The photo under the pointer remains visible during a large zoom change, and the whole field retains horizontal and vertical Space-hand panning.
- [x] At 1600 px, only nearby portrait rows and columns are mounted, including after panning deep into a large catalogue.
- [x] The 72 px minimum, focused category view and Zen Mode retain their existing behavior.

Evidence: `evidence/zoom-pan-native.json` and the read-only `evidence/release-smoke.json`.

## Whole-field hand panning (5 October 2026)

- [x] At enlarged sizes the three columns share a scrollable canvas; Space-drag moves the entire field horizontally and vertically, including the other columns.
- [x] Individual portrait frames do not scroll while the canvas moves. At compact sizes the hand gesture moves all visible columns together, while ordinary column scrolling stays independent.
- [x] The pointer shows an open hand while Space is held and a closed fist while dragging; release restores normal card interaction.
- [x] A drag does not open a profile or reorder a portrait. The canvas remains at the dragged position after Space is released.
- [x] Focused categories and Zen Mode retain the same hand behavior, and virtualized rows remain bounded in a large catalogue.

Evidence: `evidence/zoom-pan-native.json`, `evidence/zoom-pan-release.json`, screenshots and `BUILD_REPORT.md`. This supersedes the per-column Space-pan behavior documented below.

## Large portrait zoom and Space pan (5 October 2026)

- [x] Ctrl + wheel expands the saved portrait-size range to 72–1600 px, with progressively larger steps at high zoom.
- [x] A focused portrait reaches more than 1000 px high in Zen Mode; all three columns keep their own horizontal and vertical overflow at large sizes.
- [x] Holding Space over the catalogue changes to a hand cursor; dragging pans the hovered section in both directions; release restores card actions.
- [x] Panning does not activate a portrait, reorder it, or interfere with typing in editable fields.
- [x] Virtualization remains active for 1,000 portraits; frontend, Rust, native development and release checks pass.

Evidence: `evidence/zoom-pan-native.json`, `evidence/zoom-pan-native.png` and `evidence/zoom-pan-release.json`. Earlier 72–160 px entries below document the previous behavior and are superseded by this range.

## Zen Mode (5 October 2026)

- [x] The header Zen control and F11 enter real Windows fullscreen from the Portraits page.
- [x] The catalogue fills the window while the sidebar, main header and footer are hidden.
- [x] All three columns or the active focused category remain intact, including selection and independent scroll state.
- [x] Portrait profiles, context actions, folder opening and Ctrl + wheel thumbnail sizing remain available.
- [x] F11, an unobtrusive top-right control and Escape leave Zen Mode and restore the normal window.
- [x] Escape closes an open dialog, context menu or editing mode before leaving Zen Mode.
- [x] The capability grants only the native fullscreen operation required by this feature.

Evidence: `evidence/zen-mode-native.json`, `evidence/zen-mode-native.png`, frontend tests and `BUILD_REPORT.md`.

## Backup & Restore (1 October 2026)

- [x] Manual backup creates a portable `.organisation-backup` containing the catalogue and every referenced app-managed portrait, crop and Board image.
- [x] Names, notes, section/order, exact folder-link paths, tags/themes, Boards and appearance settings survive replacement restore.
- [x] Every entry has a SHA-256 digest; altered, truncated, malformed, unsafe, oversized and unsupported archives are rejected before restore.
- [x] Linked folder contents are never included or changed; an unavailable path remains stored for later relinking.
- [x] Replace creates a verified safety backup first and can roll back each database/photo swap step.
- [x] Merge uses stable IDs, avoids duplicate records, combines tag memberships, handles image filename collisions and preserves current settings.
- [x] Failed merge removes newly copied app files while leaving the existing catalogue and linked folders intact.
- [x] Daily, weekly and after-important-changes schedules persist; unchanged data does not create a duplicate automatic backup; retention is limited to 1–30.
- [x] Native open/save dialogs import and export the custom archive; managed backups can be previewed, integrity-checked and deleted.
- [x] Isolated 1,000-person replace/merge tests, final release/installer build and Explorer-context offline production check pass.
- [x] Production verification creates one verified backup of 100 portraits, 101 referenced app images and 11 tags with zero missing app files, while the complete catalogue digest remains unchanged.

Evidence: `evidence/backup-release.json`, `evidence/backup-release.png`, `test-results/native/report.json`, `test-results/native/backup-page.png` and `BUILD_REPORT.md`. Restore tests use isolated catalogues; the real-catalogue check creates and inspects a backup only.

## Front-page column colours (1 October 2026)

- [x] Header colour circles and section menus open a picker with 36 pastels and custom colour controls.
- [x] Choosing colours immediately updates only the intended column and leaves the picker open.
- [x] Customise and front-page colours stay synchronized and persist through a full process restart.
- [x] Invalid hex cannot overwrite saved colours; database failures notify and the next choice retries.
- [x] Keyboard, Escape, outside click, focus view and three desktop sizes work; reopening clears invalid drafts.
- [x] Release/installer build and read-only real-catalogue check pass with 100 decoded offline photos and unchanged data.

Evidence: `evidence/front-colour-native.json`, `front-colour-release.json`, their screenshots and `BUILD_REPORT.md`. The custom colour input's live events are automated; the native OS colour chooser's physical mouse interactions are not.

## Editorial regression audit (1 October 2026)

- [x] Selected and drag-target portraits retain distinct outlines under hover; actual reorder/move gestures preserve card data.
- [x] Long names, missing-folder warnings and three tag chips do not overlap the next virtual row.
- [x] Names, tags and small labels remain readable on tested dark, mid-grey and pastel custom colours; chosen backgrounds remain exact.
- [x] Long category names stay within compact tabs; folder-action visibility can be disabled and restored.
- [x] Release builds successfully and the real catalogue loads offline unchanged.

Evidence: `evidence/style-audit-before.json`, `style-audit-after.json`, `editorial-release.json` and their screenshots.

## Exact column colour correction (1 October 2026)

- [x] Main gallery uses each saved colour exactly, without the editorial white blend.
- [x] Pastel and custom hex choices apply independently in All/focus views and survive restart.
- [x] Dark custom backgrounds retain contrasting text; saved user colours and portrait records are preserved.
- [x] Real release verifies all three actual backgrounds against saved hex values and loads 100 images offline.

Evidence: `evidence/customise-native.json`, `evidence/editorial-release.json`. This correction supersedes the paper-tint rendering introduced by the restyle.

## Editorial gallery restyle (1 October 2026)

The latest supplied reference supersedes the earlier gold heading and large/lavender switcher visual targets below. Existing feature acceptance remains applicable.

- [x] Compact left sidebar keeps all three editing modes, search and settings available.
- [x] Centered serif title, subtitle, 300×30 slate switcher and live counts match the new hierarchy.
- [x] Three aligned independently scrolling paper-tinted panels retain saved colour choices and full-width focus.
- [x] Six portraits across each panel at the reference width/minimum saved size; responsive layouts pass 1180, 1672, 1920, 2560 and 3440px widths without horizontal overflow.
- [x] Original portrait aspect ratio and saved crop/appearance settings remain functional; three tag rows do not overlap the next portrait row.
- [x] Photo installation, name editing, folder linking, menus, profiles/tagging, Room, Tags and Ctrl+wheel resizing pass native regressions.
- [x] All ten themes, tag ordering, restart persistence and a 10,000-person collection pass existing regressions.
- [x] Release and installer build successfully; real-user launch works offline, decodes all 100 images and leaves catalogue/preferences unchanged.

Evidence: `evidence/editorial-regression-summary.json`, `editorial-native.json`, `editorial-release.json`, viewport screenshots and `editorial-wrapped-tags.png`. 57 frontend tests, 29 Rust tests and 110 native checks pass. No database/schema change.

## Column pastel choices (1 October 2026)

- [x] Each configured column offers 36 named pastel swatches and marks its current choice.
- [x] Selecting a swatch immediately changes only that column and saves across a full restart.
- [x] The colour picker and hex field remain available; the compact palette leaves the full Customise layout visible.
- [x] Escape closes the palette; colours stay with section IDs after renaming or reordering.
- [x] The real catalogue and all 100 portrait photos remain unchanged after release verification.

Evidence: `evidence/customise-native.json`, `evidence/palette-release.json`, and palette screenshots.
## Compact category switcher (1 October 2026)

- [x] Switcher is narrower, shorter, 6px higher and centred inside the middle column.
- [x] All, Blush, Powder and Cream still switch focus; selected segment fits the track.
- [x] Release build passes and existing portrait catalogue remains unchanged.

Evidence: `evidence/section-switcher-release.json`, `evidence/section-switcher-release.png`.
## Tags Hub box arrangement (1 October 2026)

- [x] Drag a full box/preview across rows to insert before or after another box, including the final position.
- [x] Show a gold placement marker and faded drag source; ordinary clicks still open collections.
- [x] A successful move switches other sorts to Manual order and saves exact placement, including pinned boxes.
- [x] Search/Pinned only disable partial-list ordering and explain how to enable it.
- [x] Move earlier/later remain available without dragging; self/external drops do not corrupt order.
- [x] Full application restart preserves order/sort and all portrait records, tag contents and memberships.

Evidence: `evidence/tag-order-native.json`, `evidence/tag-order-native.png`.
## Tags from portrait profiles (1 October 2026)

- [x] Add Tags opens the existing picker from main and themed portrait profiles, with current tags selected.
- [x] Apply persists additions/removals and returns to the refreshed profile; Cancel/Escape preserves assignments.
- [x] Search and creation of a new tag are available from the profile picker.
- [x] Removing the current collection membership safely returns to the profile, even when the card leaves the collection.
- [x] Assignments survive reload and other portraits, photos and folder links remain unchanged.

Evidence: `evidence/profile-tags-native.json`, `evidence/profile-tags-native.png`.
## Add Portrait context menu (1 October 2026)

- [x] Thumbnail size label/slider and gold Add portrait button are absent from the portrait toolbar.
- [x] Portrait and empty-column right clicks open one menu containing Add Portrait.
- [x] The add form selects the clicked portrait/column's original section in All, focus and no-result views.
- [x] Saving creates a record only in that section; cancelling preserves records and memberships.
- [x] Shift+F10 and Escape retain keyboard menu behavior and do not trigger profiles.
- [x] Ctrl+wheel still resizes within 72–160 px, saves the setting, and survives restart; ordinary wheel scrolls independently.

Evidence: `evidence/add-menu-native.json`, `evidence/wheel-size-native.json`, `BUILD_REPORT.md`.

## Portrait profiles (1 October 2026)

- [x] Single click opens the correct photo, name and every assigned tag from Portraits and all ten themes.
- [x] Tag links close the profile, open the correct collection, and retain the Room return destination.
- [x] Close and Escape restore focus and gallery position; Tab stays in the modal.
- [x] Enter opens immediately; Ctrl+click selects; double-click and the folder icon retain folder opening. Space over the catalogue now activates temporary panning, as verified above.
- [x] Windows double-click timing is respected; navigation, scrolling, context menus and editing modes suppress stale profiles.
- [x] Empty tags and absent/broken photos have readable fallbacks; saved photos display without additional cropping.
- [x] Minimum and large desktop windows fit; browsing preserves original records and memberships.
- [x] All existing photo installation, name editing, folder linking, Room and core portrait integration checks pass.

Evidence: `evidence/profile-native.json`, `evidence/profile-native.png`, profile activation unit tests and `BUILD_REPORT.md`.

## Room navigation (1 October 2026)

- [x] Room is accessible from Portraits, Tags, Customise and themed collections.
- [x] Every saved tag appears as a doorway using its saved theme and current membership count.
- [x] Doorways navigate by stable tag ID; a rename or theme change does not break the destination.
- [x] Room-origin collections return to Room; Tags-origin collections retain their Tags return path.
- [x] Search is case-insensitive, can be cleared, and survives a collection visit; keyboard activation works.
- [x] Empty Room offers tag creation; no search results has a clear recovery action.
- [x] Room fits 1180×720, 1440×960 and 1920×1080 with vertical scrolling and no horizontal overflow.
- [x] Offline release verification preserves all 100 photos, ten tags, memberships and original catalogue settings.

Evidence: `evidence/room-native.json`, `evidence/room-release.json` and `BUILD_REPORT.md`.

## Section switcher visual update (1 October 2026)

- [x] All, Blush, Powder and Cream share one lavender, rounded track with four equal tabs.
- [x] The selected tab uses the reference's pale pink fill and bold dark label; unselected labels remain muted.
- [x] The track stays within the middle header column at desktop and minimum supported widths.
- [x] All and each category retain the existing full-width focus behavior, with no catalogue data change.
- [x] Formatting, frontend and Rust tests, native layout/category checks, release build and offline release check pass.

Evidence: `evidence/redesign-1920x1080.png`, `evidence/categories-native.json`, `evidence/section-switcher-release.png`, `evidence/section-switcher-release.json` and `BUILD_REPORT.md`.

## Ctrl + wheel portrait size (1 October 2026)

- [x] Ctrl + mouse wheel over the portrait catalogue changes the existing size setting in 4 px slider steps.
- [x] Scroll up increases and scroll down decreases size; the existing 72–160 px limits are respected.
- [x] Small touchpad deltas accumulate, and a direction reversal does not carry movement from the old direction.
- [x] Ordinary wheel input still scrolls the hovered section independently without changing size.
- [x] The shortcut works in All and a focused category; the slider reflects each change.
- [x] The final value persists locally through a full native restart without rewriting portrait, section or linked-folder records.
- [x] Frontend, Rust, development/release, native wheel and portrait layout/category/catalogue regression checks pass.
- [x] Offline release verification retains all 100 existing thumbnails and the user's original saved size and catalogue checksum.

Evidence: `evidence/wheel-size-native.json`, `evidence/wheel-size-release.json`, `evidence/wheel-size-focus.png` and `BUILD_REPORT.md`. Wheel changes were tested against an isolated 1,000-record catalogue; the normal release check did not change user settings.

## Folder Linking Mode (1 October 2026)

- [x] Folder Linking Mode appears directly below Photo Installation and Name Editing on Portraits and Boards; only one mode is active at a time and all start off after restart.
- [x] Hovering a thumbnail shows a green outline and link/change cue; clicking opens the native Windows folder picker for the hovered record.
- [x] Cancelling the picker leaves the current link unchanged; choosing a Unicode folder links it and choosing again relinks it.
- [x] The target ID remains fixed while the picker is open; a busy gate prevents a second concurrent picker.
- [x] Portrait name, image, notes, section, order and other records survive linking; a Board's full name, title, cover and notes survive linking.
- [x] User folders and their files are never moved, renamed, overwritten or deleted. Stale, deleted, relative and file targets are rejected.
- [x] Search inputs, card action buttons, dialogs, hidden pages and Escape retain their expected behavior.
- [x] The three switches do not overlap other tools at 1180×720, 1366×768 or 1920×1080 on either page.
- [x] Linked paths survive a full native restart, and all prior Photo, Name, crop, portrait, Boards, category, Customise and layout native checks pass.
- [x] The optimized release and installer build successfully; offline verification on the normal Windows catalogue decodes all 100 existing thumbnails and leaves the catalogue checksum unchanged.

Evidence: `evidence/folder-linking-native.json`, `evidence/folder-linking-release.json`, `evidence/folder-linking-release-active.png` and the regression reports in `BUILD_REPORT.md`. Native picker selection and cancellation were exercised only against the isolated test catalogue; the release check did not alter user links.

## Name Editing Mode (30 September 2026)

- [x] Toggle is directly below Photo Installation Mode on both catalogue pages and starts off.
- [x] Rollover turns the editable text red, focuses it and selects the existing value; typing needs no click.
- [x] Enter saves; Esc cancels; clicking elsewhere saves a valid change; unchanged hover does not write.
- [x] Dirty edits remain attached to the original record when the pointer moves to another card.
- [x] Search/modal focus is respected; inline Enter does not open a linked folder.
- [x] Unicode input, focused categories and virtual-row unmount saves work in the native application.
- [x] Blank/overlong names and stale/deleted records cannot overwrite saved data; a native database failure allows retry.
- [x] Board visible titles edit independently of their separate full names, notes and cover images.
- [x] Both toggle rows fit the 1180×720 minimum window and larger sizes on both pages.
- [x] Changes survive restart; both editing modes reset to off; linked files and thumbnail paths remain intact.

Evidence: `evidence/name-editing-native.json`, frontend inline-edit tests, Rust rename tests and `BUILD_REPORT.md`.

## Photo Installation Mode (30 September 2026)

- [x] Starts off; explicit toggle enables hover-to-highlight and Ctrl+V installation.
- [x] Windows bitmap and registered PNG clipboard images save directly without selecting a card or opening a popup.
- [x] Portraits keep their 31:40 frame and retain their source for later crop editing; board covers keep their landscape frame.
- [x] Pointer movement during saving cannot redirect the accepted paste; repeated keys cannot start competing saves.
- [x] Virtual scrolling hit-tests the current visible thumbnail rather than reusing a stale ID.
- [x] Search text, dialogs, menus, hidden pages and card action buttons do not receive accidental photo replacements.
- [x] Invalid clipboard content or a deleted destination leaves existing records/images intact and cleans temporary images.
- [x] Titles, names, notes, order, linked folders and original files are preserved.
- [x] Escape/toggle exits; saved photos survive a full restart and the mode resets to off.
- [x] Header controls fit at 1180×720, 1366×768 and 1920×1080 on both catalogue pages.

Evidence: `evidence/photo-installation-native.json`, frontend session tests, Rust board-image test and `BUILD_REPORT.md`.

## Customise page (30 September 2026)

- [x] Opens from Portraits, Boards and Settings; only real navigation destinations are shown.
- [x] Starts with Column colours; no preview, gallery or removed introductory headings.
- [x] Real saved category colours validate and remain attached to IDs after rename/reorder.
- [x] Fonts render locally and update their intended roles; branding and card overrides persist.
- [x] Overlay, radius and shadow affect portrait/landscape thumbnails once, without changing source/cache/export pixels or blocking interaction.
- [x] Toggle/zero values work and disabled overlay controls retain their values.
- [x] Saves coalesce, remain ordered, report failures and survive normal close/full restart offline.
- [x] Desktop layouts at 1366×768 and 1920×1080 remain readable and have no horizontal overflow.
- [x] Existing portrait, Boards, folder, crop, search and focused-category regression suites pass.

Evidence: `evidence/customise-native.json`, `evidence/customise-release.json` and the regression reports listed in `BUILD_REPORT.md`.

## Launch and persistence

- [ ] App launches without internet.
- [ ] App opens to three pastel sections.
- [ ] Three default sections are seeded only once.
- [ ] Added portrait persists after restart.
- [ ] Renamed section persists after restart.
- [ ] Portrait size persists after restart.

## Visual

- [ ] Main heading reads `ORGANISATION`.
- [ ] Heading is centered and gold.
- [ ] Blush is approximately `#FAE0EE`.
- [ ] Powder is approximately `#E3EBF1`.
- [ ] Third section is soft cream.
- [ ] Portrait names appear beneath thumbnails.
- [ ] Controls do not visually dominate the catalogue.
- [ ] Reference image remains recognizably the design ancestor.

## Three-column / focus behavior

- [x] Three sections appear at once in `ALL`.
- [x] Each column can scroll without forcing the other columns to scroll.
- [x] Focus on Blush fills the content width.
- [x] Focus on Powder fills the content width.
- [x] Focus on Cream fills the content width.
- [x] Returning to `ALL` restores three columns.
- [x] Category headings activate the corresponding full-width view; repeated tab selection stays focused.
- [x] Overview and focused categories retain separate scroll positions during the session.
- [x] Search, selection and thumbnail size survive category switches; hidden panels are not keyboard-focusable.
- [x] Empty categories fill the available width and height with their pastel background.

Category behavior verified on 30 September 2026 with `scripts/native-categories.mjs` (1,000 isolated fixture records), existing native portrait regressions and responsive layout checks. Evidence: `evidence/categories-native.json`, `evidence/categories-portrait-regression.json`, `evidence/redesign-native.json`.

## Portrait CRUD

- [ ] Add portrait with name only.
- [ ] Add portrait with thumbnail.
- [ ] Edit name.
- [ ] Edit notes.
- [ ] Change section.
- [ ] Delete card.
- [ ] Delete card confirmation explicitly says linked files are not deleted.

## Folder linking

- [ ] Link an existing local folder.
- [ ] Link a folder on a second drive if present.
- [ ] Link a folder containing spaces.
- [ ] Link a folder containing Unicode characters.
- [ ] Double-click card opens linked folder.
- [ ] Folder action opens linked folder.
- [ ] Copy path produces correct path.
- [ ] A non-linked card offers Link Folder.
- [ ] A missing linked folder shows unavailable state.
- [ ] Relink repairs the card.
- [ ] Deleting the portrait card leaves linked folder and files untouched.

## Thumbnail safety

- [ ] Selecting thumbnail does not modify original.
- [ ] Moving/deleting original selected image does not break the app-owned thumbnail.
- [ ] Replacing thumbnail works.
- [ ] Invalid image produces a friendly error.
- [ ] Missing thumbnail uses a clean placeholder.

## Drag and ordering

- [ ] Reorder inside Blush.
- [ ] Reorder inside Powder.
- [ ] Reorder inside Cream.
- [ ] Move a portrait between sections.
- [ ] Order persists after restart.
- [ ] Search/filter does not corrupt stored order.

## Search

- [ ] Search finds portrait by partial name.
- [ ] Search is case-insensitive.
- [ ] Clearing search restores catalogue.
- [ ] No-result state is clean.

## Scale / stability

- [ ] Development fixture can create 1,000 fake portraits.
- [ ] Scrolling remains responsive with 1,000 records.
- [ ] Repeated switching between All/Focus does not leak/crash.
- [ ] Disconnecting an external drive does not prevent app launch.
- [ ] Missing paths do not block unrelated cards.
- [ ] Release build succeeds.

## Safety inspection

- [ ] No code path deletes linked user folders.
- [ ] No user path is concatenated into a shell command.
- [ ] No remote web content is loaded in the app.
- [ ] No telemetry/network dependency is required.
- [ ] Tauri permissions are no broader than necessary.

## Tags and themes extension

- [ ] One person can have one tag or 10+ tags; 100+ people can share a tag across every colour column.
- [ ] Empty tags remain visible with assignment, tag and theme actions.
- [ ] Rename preserves identity; deleting a heavily used tag preserves every original person and linked folder.
- [ ] Card/edit/context tagging, clickable chips and bulk add/remove work without removing unrelated tags.
- [ ] All ten themes differ in typography, header/frame/layout treatments and remain usable at 1180×720, 1672×940 and 1920×940.
- [ ] Rapid switching leaves no stale theme or people; mounted DOM, listeners and collected heap remain bounded.
- [ ] Theme draft cancel, save, reset, copy, duplicate and named presets work independently per tag.
- [ ] Pin, Hub ordering, per-tag portrait ordering and view preferences persist.
- [ ] Merge confirms and unions membership; tag duplication starts empty.
- [ ] Themed pages retain original folder opening and name editing; all legacy editing modes pass their regressions.
- [ ] 10,000-person collections virtualize and search correctly.
- [ ] Restart restores tags, membership, themes, overrides, custom presets, pin/order and preferences.
- [ ] Version-3 migration backs up first and preserves original rows; release starts offline with existing portraits/photos intact.

## Feedback extension

- [x] Sidebar opens a local Feedback page with All, Ideas, Problems, Design, Workflow and Next Release tabs, counts and keyboard tab navigation.
- [x] Create/edit Unicode titles and multiline notes; category, priority and status persist.
- [x] Autosave serializes rapid edits, shows save state, and flushes before leaving the page.
- [x] Native window close is blocked on a save error; corrected text is saved before close.
- [x] Validation/database failures retain the draft and allow correction/retry.
- [x] Duplicate, archive, unarchive and confirmed delete work; cancelling deletion preserves the note.
- [x] Search includes title/body, empty results are clear, and category counts follow the archive view.
- [x] Manual drag and earlier/later controls persist ordering within a category; filtered drag is disabled.
- [x] Layout remains usable at 1180×720, 1672×941 and 1920×1080 with independently scrollable panes.
- [x] Full process restart preserves note data and order.
- [x] Backup counts include Feedback; replace restores it, merge preserves current notes, and safety archives include current notes.
- [x] Version-4 archives remain supported and migration backs up before upgrading the database.
- [x] Isolated native tests preserve original portraits, tags, sections, settings and linked-folder contents.

## JPG filename import

- [x] One or several JPG/JPEG files dropped into a column create portraits named from the exact filenames without extensions.
- [x] The import preview shows filenames, resulting names and destination column before saving.
- [x] The native file picker accepts multiple JPGs; the selected paths use the existing app-managed thumbnail copy flow.
- [x] A JPG dropped onto a portrait replaces the photo; its name changes only when Use filename as name is selected.
- [x] Replacement preserves the portrait ID, folder link, notes, tags and section.
- [x] Original JPG files are unchanged; generated thumbnails decode offline and survive restart.
- [x] Invalid JPG content fails without creating a broken card; partial multi-file imports report progress and avoid duplicating successful cards on retry.
- [x] Existing gallery, editing, folder-link, backup and 1,000-card native checks pass after the import addition.

### PNG extension

- [x] Mixed JPG/JPEG/PNG selection or drop derives each portrait name from its filename and shows it in the correct column.
- [x] PNG dropped onto an existing portrait replaces its photo while retaining the current name by default; Use filename as name still works.
- [x] PNG transparency remains in the app-managed PNG thumbnail; originals remain unchanged.
- [x] Invalid PNG content fails cleanly and partial imports do not duplicate completed cards.
- [x] Native picker accepts PNG paths, imported cards persist through restart, and existing portrait/folder/backup native checks pass.

## Extra canvas space for momentum pan

Historical behavior: the large travel allowance in this section was replaced by **Bounded surrounding canvas (23 October 2026)** above. Shared canvas scrolling also supersedes the original independent compact-column wheel behavior.

- [x] The photo field starts aligned and permits two viewport lengths of travel on every edge, with an 800 px minimum.
- [x] Space throws coast through the added top/left space at compact density, retaining the fixed grid and photo crops.
- [x] Compact columns retain independent ordinary wheel scrolling; hand motion continues beyond the bottom once all columns reach their last thumbnail.
- [x] Zoom anchors remain stable within the added margins and whole columns scale together without reflow.
- [x] Reset view interrupts motion, restores the photo origin and clears all column offsets without changing zoom.
- [x] Returning from Room, Focus, Zen and fewer categories work with the extended canvas.
- [x] Isolated native tests preserve all portrait and category data and report no page errors.

## Clothes Atelier canvas grid

- [x] The main photo canvas uses the Clothes Atelier grid: 1 px blue-grey lines at 25% opacity, with fixed 48 px squares.
- [x] Grid spacing and position stay fixed while columns pan, coast, zoom, reset, navigate and enter Zen.
- [x] The grid stays behind the columns and does not appear in the header, sidebar or footer.
- [x] Native checks preserve the isolated catalogue and report no page errors.

## Fit on Screen

- [x] Every app action menu includes Fit on Screen, including portrait, category, column, board and thumbnail-editor menus.
- [x] Empty canvas, All and other non-editable app space offer a view menu with Fit; Shift+F10/Context Menu opens it by keyboard.
- [x] Fit restores 100% catalogue zoom, resets canvas and all column offsets, stops momentum, exits Zoom tool and saves the zoom.
- [x] Selected category, search, Zen state and all record/photo/folder data are preserved; Escape cancels without changing zoom.
- [x] Thumbnail-editor Fit closes only its context menu and preserves the draft; native text-editing menus remain available.
- [x] Board-menu Fit restores the portrait canvas correctly when returning; original zoom persists after full restart.

## Bounded Import inbox Fill — 2 November 2026

- Generated native tests cover 8192×1, 1×8192, 1×1, wide/tall/square and matching-frame images; exact 620×800 Triangle output, centered enclosing crop, alpha and unchanged source pixels/bytes.
- Real intake scan/process fixtures check resulting portrait/preview/owned source and journal status after a database reopen; repeat import stays idempotent.
- Changed sources are refused; explicit duplicate review is retained; a failed journal commit rolls back portrait/media and retries successfully.
- Arithmetic intermediate/vertical-pass estimates are distinguished from measured RSS. Old unbounded resizing is never executed on extreme inputs.
- This upgrade's fixtures/build/evidence are separate from the active qualification. Its immutable binary/harness and normal/laptop executables retain their hashes. No old-build qualification time or verdict applies to the new executable.

## Durable restore and retained-work startup — 2 November 2026

Automated native fixture coverage (not an observed GUI acceptance claim):

- Intent/commit protocol, every database/WAL/SHM/media move boundary, interrupted rollback replay, committed completion and repeated recovery.
- Real WAL-backed saved rows and matching media, real Replace archive round trip, retained prior pair, existing Merge/old-format/arrangement-transfer regressions.
- Missing/empty catalogue evidence versus fresh initialization; malformed/unreadable journals/markers; readable but unflushable marker; unsafe junctions, invalid types/ancestors and NotFound-only absence.
- Lifetime resolved-root ownership, separate-process refusal/release, in-process file-operation exclusion, busy SQLite reader refusal and recovery from Windows handle-blocked renames.

See `RESTORE_RECOVERY.md`, `evidence/restore-durable.json` and BUILD_REPORT for exact final checks, retained fixture evidence, separate executable and limitations. Old-build qualification does not certify this new binary.
