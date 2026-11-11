# Current module map — architectural cleanup, 2 November 2026

The current ownership/dependency map and validation results are in [REFACTORING.md](REFACTORING.md). React composition delegates navigation/import/menu, backup scheduling and fullscreen state to focused hooks. Native backups separate archive validation, portable SQLite conversion and additive merge; repository settings policy is isolated from its transaction. Pending preferences remain owned until acknowledged, and accepted automatic backup operations participate in native close waiting. Schemas, formats, recovery decisions and edition gates are unchanged.

The following dated architecture notes remain as historical design context.

# Architecture

## Canvas group selection and movement (28 October 2026)

`workspace/useSelection` owns rectangle, modifier/range, cancellation and edge-scroll state. `useSelectionGrid` registers virtual grid layouts; pure `selectionGeometry` hit-tests their scaled rows/columns, including unmounted portraits. Space pan, active zoom, controls and selected-card drags retain their input paths. `PortraitDragContext` carries an ordered ID block; the insertion hook, card fallback and category background route one drop to a batch action. Main range/group ordering follows configured category order rather than alphabetical database section IDs.

`SelectionActions` exposes scoped moves, a frozen deletion confirmation and protected Delete-key handling alongside the existing Workspace task/Undo boundary. `ToolsAction::Move` and `ReorderTag` validate every ID/target and commit one native transaction; the existing labelled history scope records one Undo. Category moves compact source orders and preserve non-position fields. Collection reorders update only `portrait_tags.sort_order`; neither path accesses user folders or requires a migration/capability change. Deletion reuses the established Trash/media-retention implementation.

## Studio workflows (27 October 2026)

`features/power` contains typed domain DTOs/actions, a shared context and serialized task hook, pure CSV/rule/colour helpers, profile/review controls and paginated Studio panels. React performs no raw SQL or Windows folder opening. New commands in native `power` validate actions and operate through the existing repository, foreign keys, transaction and labelled history boundaries. Image/disk/indexing operations use blocking workers. Accepted tasks join the existing native-close wait mechanism; UI failures retain drafts or durable queue entries for retry.

Albums extend the existing crop importer/editor using a validated draft token and optional album-photo ID. A current-cover edit updates both album and compatibility cover in one transaction; other album edits keep their own transforms. Named links resolve stored IDs natively and reuse the fixed Windows folder API. Project membership order and decisions are independent from global portrait metadata and global review values. Smart Room rules evaluate live without changing tags, membership or the permanent canvas layout. Quick search is bounded to 40 rendered results; project/candidate/Studio rosters use pagination.

Explicit inbox scans are nonrecursive and decode only chosen JPG/PNG candidates; exact image fingerprints include dimensions and orientation-normalized pixels. Pending entries are persistent. Imported portrait/crop and completed entry commit together, with duplicate checks and retry guards. CSV parses strict quoted records, maps known IDs, previews and atomically applies batches through native validation. Colour indexing is derived from small thumbnail samples and contains no face identification or remote dependency. Storage inspection retains media referenced by domain data, settings, Trash and history; only old unreferenced owned UUID files can be reviewed for cleanup.

History triggers now insert a batch header only when absent rather than using INSERT OR IGNORE. This avoids an outer UPSERT's conflict policy overriding the trigger's conflict handling during a multi-write operation. A regression test covers multiple UPSERTs in one batch and complete Undo. Schema-7 tables participate in migration safety, Trash recovery and portable backup/merge; active and recovery image paths are rewritten at the destination. No new runtime package, filesystem capability or network access was added.

## Browsing tools (26 October 2026)

`features/navigator` renders a lightweight SVG category overview and clipped viewport rectangle from the existing `PortraitCanvasController`. Map coordinates account for the SVG's contain/letterbox transform and the canvas's committed runway/frame origin. Clicks centre the camera; a drag starting inside the outlined viewport preserves its pointer offset to avoid jumping. Pointer/keyboard navigation cancels momentum and updates the same outer scroll element used by hand pan and native scrollbars. No card clones, photo loads, extra scroll container or grid reflow are introduced. The panel is shown only with the main All/Focus/Zen roster, and its optional props leave other canvas consumers unchanged.

`features/review` captures the visible portrait IDs/order when opened and resolves one current photo at a time using the existing `contact_sheet_sources` native command with `originals: true`. The command's existing validated ID and app-owned-path checks restrict access; retained crop sources are preferred, with thumbnail/placeholder fallbacks. The UI discards stale async results on navigation, recovers from broken image paths and labels legacy previews. `reviewSelection` resolves captured IDs against shared records in linear time. Tag pages report their locally filtered/sorted roster through a stable callback so opening review does not use stale parent state. Review uses the existing modal focus trap and fullscreen API; close restores the prior fullscreen state and main-canvas scroll. It does not modify crop transforms or catalogue records, and loads no image collection in advance.

`features/sidebar` controls the existing `--sidebar-width` token and supplies a keyboard-accessible resize separator plus a 56 px collapsed rail. Pointer capture supports resizing outside the edge, Escape/cancel restores the starting width, and pointer release flushes the existing serialized settings writer. Resizing stops camera momentum and pending profile activation without changing the camera's zoom or persistent portrait layout. The grid-aligned sidebar rows and existing responsive defaults remain in use.

Four validated keys in the existing SQLite settings table hold Navigator visibility/width and sidebar collapse/width. No migration, new native command, filesystem capability, runtime dependency or network access is required. Native tests use an isolated 1,000-record catalogue and generated original/thumbnail fixtures; they do not open the desktop catalogue. Collage Atelier was inspected only as a reference and remains unchanged.

## Reset framing (23 October 2026)

Reset View is now a whole-roster camera fit. `resetFrameSize` derives an integer zoom from the committed unscaled plane bounds and the usable viewport minus a 32 px frame on each side. `resetFrameInsets` centres the scaled group, leaving equal opposing margins and at least 32 px around it. Photo/grid layout remains at the reference scale; only the complete plane is transformed, so row counts, ordering and crop proportions stay fixed.

`usePortraitCanvas` queues a fit/home request, stops motion and clears a pending anchor. Its layout effect measures the current visible roster after layout, persists the fit size and waits for that size to commit before restoring the shared scroll origin. This handles repeat Reset, Focus, Zen, layout changes and hidden galleries. The plane publishes its actual per-axis inset through inline left/top offsets; anchor restoration reads that committed origin, avoiding drift when a centred frame changes during zoom. Fractional plane height is measured rather than truncating `offsetHeight` before scaling.

The camera size preference now accepts integer values **1–1600**; default/original zoom remains 72. Wheel steps below 72 are proportional and at least one unit, and scrub zoom shares the lower bound. Existing SQLite settings store the number without a schema migration. Saved main views carry an optional `framed` flag and accept low camera zoom; collection view size retains its existing 72 minimum. Legacy views default to the original frame. A new app session starts with the saved zoom; pressing Reset refits the frame to the current window.

The right-click Fit on Screen action remains separate: original zoom 72, original 144 px frame, cleared pan and stopped motion. Bounded extra runway is still at most 48 screen pixels per axis, measured outside the current frame. Very large/asymmetric rosters can have different horizontal and vertical margins; the group is centred without distortion. The minimum camera zoom is 1/72 of original, so exceptionally large rosters may still need panning at that limit.

## Bounded surrounding canvas (23 October 2026)

`panRunway` now returns 10% of each viewport axis capped at one 48 px grid square, replacing the old two-viewport / minimum-800-px allowance. Together with the existing 144 px screen-space frame, each outer edge has at most 192 px of surrounding space, independent of zoom. Native scroll extents constrain wheel, scrollbar, hand-drag and momentum together; the momentum controller already zeros an axis when the browser can no longer scroll it. No separate event-specific boundary is required.

The spacer follows the scaled roster dimensions plus this bounded frame. Its width is at least `viewport.width + runway.x`, so a narrow manually sized roster can still reach the home scroll origin and Reset remains exactly 144 px from the left. When a viewport is wider than the whole roster, the remaining visible empty area is unavoidable screen space rather than extra scroll travel. Existing runway-delta handling preserves the visible position on resize, native clamping handles shrinking extents, and Reset/Fit and saved views use the same logical origin. Integer layout-height rounding may produce sub-layout-pixel differences magnified at maximum zoom; bounds assertions account for that precision without permitting extra screens of travel.

This user-requested limit supersedes the earlier large momentum-pan runway. The shared scrolling, fixed grid, scaled columns, row-count layout, virtualization, stored data and native capabilities are unchanged.

## Zoom drag direction (19 October 2026 update)

The user's latest direction preference supersedes the original scrub-zoom direction: positive horizontal drag displacement zooms in; negative displacement zooms out. `scrubbedPortraitSize` applies `round(startSize * exp(deltaX / 240))` within the existing 72–1600 bounds. It still uses absolute displacement from the initial click, so reversing to the starting point restores the starting size. Normal/Zen tooltips, unit tests and the native scrub harness use right-in/left-out. Anchoring, gesture priority, Space hand-pan and wheel behavior are unchanged.

## Roster home margin on the canvas grid (19 October 2026)

`features/portrait-size/canvasFrame.ts` defines the stationary grid's 48 px cell and the roster's three-cell/144 px home margin. `PortraitCanvas` provides the CSS variables and extends its scroll spacer with the extra margin. The absolute plane origin is the existing pan runway plus this inset, leaving category/reference-photo widths untouched. Reset returns the outer scroll viewport to its existing runway origin, placing the roster at the requested margin. Resize preserves the visible position through the existing runway adjustment; Focus and Zen use the same frame.

Zoom anchors contain plane-local coordinates, so `usePortraitCanvas` restores their scroll position against runway plus margin. Virtualization keeps its existing runway-relative viewport offsets; section offsets are measured from actual committed rectangles and include the inset divided by scale. This keeps zoom anchored and lower/offscreen rows correctly culled. The stationary background grid, shared scrollbars, momentum/pan behavior, preference storage and catalogue records remain unchanged.

## Category boundary follows manual row width (19 October 2026 correction)

Manual `galleryCanvasLayout` tracks now use `grid.contentWidth + 2` for the row and its two borders, even when narrower than the normal category. The viewport/focus-derived reference `baseWidth` remains independent, preserving photo dimensions. Auto retains the normal composition. Following track offsets use the resulting widths and existing gap; the canvas still retains its minimum viewport size and pan runway. This supersedes the following historical section's minimum-width reservation.

Each gallery category is an inline-size CSS query container. Below 260 px the heading puts colour/menu actions above a full-width name/control area; row-count labels and footer text wrap. This keeps narrow tracks usable without introducing a large minimum width or changing thumbnail geometry. The existing section layout effect and virtualized offsets respond to the committed header/track layout. Persistence, gestures and shared scrolling are unchanged.

## Row count independent of portrait size (19 October 2026 correction)

The user's clarification supersedes the previous per-row behavior: changing the requested column count changes wrapping and content extents, not thumbnail width or height. `fixedPortraitLayout` derives photo width from the reference automatic density, then applies the chosen count only to rows/content width. Explicit pixel grid tracks avoid fractional redistribution when the count changes.

`galleryCanvasLayout` derives a reference width from the current viewport/focus composition and actual CSS panel gap. It reserves at least the normal category width for usable headers, and expands a category when its same-sized row needs more room. Subsequent categories receive separate tracks after it, so cards do not overlap. `PortraitCanvas` uses the sum of those tracks for its plane and scroll spacer; the outer canvas retains travel room on both sides. `SectionColumn` remeasures its position when the supplied logical section-left changes, keeping horizontal virtualization correct after another category expands or contracts.

Row-count edits stop momentum while preserving pan and zoom, so changing an off-centre category's control does not send the user back to another category. Reset and Fit remain explicit view actions. Preference keys, validation, Auto behavior and storage format are unchanged. Existing automatic layout and normal responsive/focus sizing remain the reference; the count control no longer affects that reference size.

## Per-category photos per row (19 October 2026)

`PhotosPerRowControl` appears beneath each category's portrait count. It accepts integer counts 1–24, keeps incomplete/invalid typing local, applies valid numbers immediately, and restores the saved value on blur. Auto saves `null`; the field shows the currently calculated automatic count as a placeholder rather than treating it as a manual override. This allows explicitly entering the same count as the automatic layout, and avoids an out-of-range manual value when an unusually wide automatic layout has more than 24 columns.

The new control's label, input and Auto button are excluded from scrubby-zoom and hand-pan click interception. The controls retain their normal cursors and text selection while a canvas tool is active; canvas gestures outside the control retain their existing priority.

`state/columnPreferences.ts` owns shared frontend bounds and validation. Three separate scalar settings — `portrait_columns_blush`, `portrait_columns_powder`, `portrait_columns_cream` — use the existing optimistic settings writer and SQLite settings table. Independent keys prevent coalesced updates from overwriting another category's choice. Rust validates each value as null or an integer in 1–24 inside the existing settings transaction; invalid batches roll back. Category names may change without changing their stable setting keys. No schema change/migration is required.

`fixedPortraitLayout` accepts an optional column override, otherwise retaining the previous automatic density. A manual count fits its photos into the available category width at the original scale and stays fixed through zoom, Focus/All, Zen and window resizing. Changing the preference resets canvas pan and interrupts momentum without changing zoom, selection or records. Horizontal and vertical virtualization still use the shared canvas. Section offsets are measured after layout; the grid's vertical offset is subtracted from the canvas scroll position so the taller heading and dense rows do not prematurely cull visible cards.

## One shared portrait canvas at every zoom (19 October 2026)

The user's instruction to prevent individual-column scrolling supersedes the original independent-column requirement. `PortraitCanvas` uses its full content-height plane at original and enlarged zoom. App passes the shared-canvas virtualization mode to every `SectionColumn`; the column containers have visible overflow and do not own scroll offsets. Native wheel/keyboard input and the outer horizontal/vertical bars scroll the canvas. Space-drag and momentum target only the outer gallery; the former compact-column pan adapter has been removed. The controller publishes logical viewport offsets at scale 1 as well as larger scales, and derives zoom anchors solely from the plane. Reset and Fit restore the outer canvas origin.

Horizontal virtualization measures each section's logical position in a layout effect after Focus/All changes have committed, using the actual outer scroll position and runway origin. Measuring a hidden section's previous rectangle during render could incorrectly hide all its cards after returning to All. The native scrollbar harness now asserts that all three columns contain rendered portraits after focus/Zen/resize/Fit transitions, and verifies bottom rows at original zoom without rendering the whole catalogue.

## Scoped bulk portrait deletion (19 October 2026)

`features/delete-all/DeleteAllDialog.tsx` owns review/password/acknowledgement and request lifecycle. App freezes the full current category or collection's portrait IDs when review opens; search is not a deletion scope. No All-catalogue delete scope exists. The typed service sends a category/collection ID and expected IDs to `bulk_delete::delete_all_portraits`.

Rust validates the password hash and independently derives the scope's current IDs. It creates a verified portable safety backup with the catalogue mutex held, then validates the IDs again under an immediate SQLite write transaction before deleting and normalizing affected category order. This catches another instance changing the scope while a backup is being created. Existing FK cascades remove memberships/crops; definitions remain. Cleanup after commit consults surviving file references and uses the existing strict UUID/app-owned-path guard. Cleanup failure must not turn a committed operation into a retryable deletion error.

`backups::create_safety_backup` is the locked snapshot entry point. `archive_database_copy` shares archive normalization, writing and validation with existing manual/automatic backup creation while preserving those commands' prior mutex lifetime. The resulting safety archive uses the existing Backup / Restore format and UI. No schema migration or additional native permissions are involved. A backup failure aborts deletion; an already committed deletion cannot be retried merely because its UI refresh failed.

## High-level

```text
React / TypeScript UI
        |
        | typed services
        v
Persistence service -------- SQLite
        |
        +-------------------- app settings
        |
        v
Tauri commands/plugins
        |
        +-- native folder picker
        +-- native image picker
        +-- safe folder validation
        +-- safe Windows Explorer open
        +-- copy thumbnail into app-owned storage
```

## Separation of concerns

### Implemented portrait canvas boundary (6 October 2026)

The existing React/Tauri stack and persistence contracts are unchanged. The portrait canvas now has explicit ownership:

- `src/App.tsx` owns page navigation, selected/focused portraits, editing modes, dialogs, section actions and the connection to `useCatalogue`. It supplies stable callbacks for saving the portrait size, flushing settings and exiting the Zoom tool.
- `src/features/portrait-size/usePortraitCanvas.ts` owns the viewport/plane refs, measurements, zoom anchor, current input size, pan origin, reset token, and wheel/hand/scrubby-zoom subscriptions. `active` enables measurements and input only while the loaded portrait page is visible. Every observer and input subscription returns its cleanup, including on React StrictMode replay. The gallery remains mounted when another page opens, preserving its view.
- `src/features/portrait-size/PortraitCanvas.tsx` renders the existing viewport, scrollable sizing element and transformed plane without adding a DOM wrapper. It forwards external image drops with their original target. App supplies the section children; the presentation component neither reads nor writes catalogue records.
- `src/features/portrait-size/canvasCoordinates.ts` converts between screen-pixel scroll positions and unscaled canvas positions. Pan runway distances and viewport width/height use screen pixels; viewport left/top and zoom-anchor content coordinates use unscaled canvas units. Both anchored zoom and scroll-driven virtualization use the same offset conversion.
- Existing `wheelSize.ts`, `spacePan.ts`, `scrubbyZoom.ts`, `panRunway.ts` and momentum modules remain responsible for their input/physics rules. `SectionColumn` retains independent compact scrolling and virtualized card rendering. These modules do not gain database dependencies.

Input may arrive before React has painted a queued size. The controller accumulates requested sizes in a ref but captures anchors using the scale currently rendered in the DOM. Preserve that distinction to avoid zoom jumps. After applying an anchor it reads back browser-clamped scroll values before updating virtualization.

`resetView` stops motion and restores canvas/column offsets without changing zoom. `fitOnScreen` also requests the existing 72 px baseline and exits the Zoom tool; a fit requested from another page reinitializes the origin once the gallery is visible again. Settings still go through the existing ordered, debounced writer. Changing momentum stops current motion and updates the input preference ref immediately before App saves it.

Focused controller tests cover queued zoom anchors, transition from independently scrolled columns, lifecycle cleanup, reset/fit, and image-drop routing. Native scripts cover actual browser scroll limits, geometry, momentum, navigation, Zen, context menus and restart persistence; JSDOM geometry alone is not a substitute for those checks.

### UI layer
Components should not contain raw SQL or direct Windows process logic.

Suggested modules:

```text
src/
  app/
  components/
  features/
    portraits/
    sections/
    search/
    settings/
  services/
    db/
    folders/
    thumbnails/
  state/
  styles/
  types/
```

### Rust/Tauri layer

Suggested:

```text
src-tauri/src/
  lib.rs
  commands/
    folders.rs
    thumbnails.rs
  error.rs
```

Rust commands should be narrow and typed.

## Folder commands

Recommended commands:

### `validate_folder(path)`
Returns:
- `exists`
- `is_directory`
- normalized/canonical form where safe
- an error code rather than a raw panic

Do not discard the user's stored path merely because validation currently fails.

### `open_folder(path)`
Windows behavior:
- validate the path is an existing directory;
- call Windows Explorer using a fixed executable/API;
- pass the folder path as an argument;
- never build a shell command string;
- never use `cmd /C <user data>`.

### `copy_thumbnail(source_path, portrait_id)`
- validate supported extension;
- validate file exists;
- copy into application-owned thumbnail directory;
- create a collision-safe filename;
- optionally generate a reduced-size cached derivative;
- return app-owned path.

## SQLite access

Keep DB operations behind repository/service functions.

Suggested repositories:
- `sectionsRepository`
- `portraitsRepository`
- `settingsRepository`

Use parameterized statements only.

## State

Use React state plus a small dedicated store only if needed. Avoid duplicating the entire SQLite database into a complex global store.

Persistent source of truth:
- SQLite.

Ephemeral UI state:
- active view mode;
- selected portrait;
- dialog state;
- current query;
- local drag state.

## Drag and drop

Two distinct operations:

1. **Internal card drag**
   - reorder inside same section;
   - move to another section;
   - persist final sort orders transactionally.

2. **OS folder drop**
   - where Tauri exposes a dropped filesystem path, detect directory;
   - create/link flow;
   - do not recurse through the dropped folder during MVP.

## Sorting

Use a stable sortable position value per section.

Simple acceptable MVP:
- integer `sort_order`;
- transactionally renumber affected section after a completed drag.

For very large datasets, a fractional ordering strategy may be introduced later.

## Thumbnail performance

Do not decode original giant images for every card on every render.

Preferred:
- app-owned thumbnail cache;
- create a moderate portrait preview derivative;
- lazy load;
- virtualize large grids.

## Error handling

Provide user-friendly categories:
- folder_missing
- folder_not_directory
- permission_denied
- thumbnail_invalid
- database_error
- unknown

Log technical details locally for debugging, but do not expose Rust stack traces in the UI.

## Tags and theme engine

Portrait profiles live in `src/features/profile/`. App stores only the selected profile ID and resolves its current portrait and complete membership list from the catalogue snapshot. The neutral native dialog shares local thumbnail paths and tag IDs; clicking a tag uses the existing collection navigation, preserving the Room/Tags return origin. The shared modal explicitly restores focus without scrolling and wraps Tab/Shift+Tab inside its visible enabled controls.

`useProfileActivation` owns one cancellable timer for the visible catalogue. `load_catalogue` adds transient `doubleClickInterval` metadata from Windows `GetDoubleClickTime`; no setting or schema changes are involved. A single click selects immediately and schedules the profile after this interval plus 30 ms. Double-click, drag, context menu, a new pointer action, keyboard action, wheel/touch scrolling, window blur, navigation, editing mode activation or unmount cancels it. Browser-generated focus scrolling and scroll anchoring do not cancel the user's click. Detached/hidden cards and open dialogs/menus cannot produce stale profiles. Enter opens immediately; Space and Ctrl/Shift-click remain selection-only. Existing editing modes receive no profile activation object.

`RoomPage` is a read-only visual entrance to the saved tag collections. It derives doorway palettes and fonts from the same theme resolver, and counts from existing memberships. It adds no database tables or copies. The Room remains mounted while hidden to preserve its search and scroll during collection visits. App navigation remembers whether a collection was opened from Room or Tags; chip navigation within a collection retains that return destination. Explicit Tags navigation clears any previous collection selection.

`src/features/tags/` contains the neutral Hub, searchable membership tools, a single reusable `TagPage`, virtualized people grid, context/chips, typed IPC service, and theme editor. `themes.ts` provides ten complete `ThemeDefinition` presets and the editor field schema. Resolution layers a validated saved preset and per-tag overrides without mutating either base or sibling tags. Scoped CSS variables, header/frame attributes and lightweight decorative SVGs implement the visual variants. Theme styling never depends on a tag's name.

Tag pages reuse `PortraitCard`, the existing native folder service, shared portrait editor, crop tools, and editing modes. Dialogs render outside the themed page to retain readable neutral controls. The original three-column catalogue stays mounted when navigating; TagPage is keyed by stable tag ID so transient query/filter/scroll state cannot leak between collections. View size and sort persist per tag. A shared context enables chip navigation from any portrait.

`src-tauri/src/tags.rs` owns tag SQL, transactional memberships, merge/reorder and theme validation. SQLite remains the only persistent store. VirtualPeople mounts visible rows plus overscan, and PeoplePicker virtualizes its checkbox list, supporting 10,000-person bulk selection without 10,000 card elements.

Theme motion is brief and interaction-driven; reduced-motion preferences disable it. Decoration never captures pointer input. Per-tag photo effects are display-only, preserving cached originals and saved crops. Themes use bundled/system fonts and generated CSS/SVG decoration, with no runtime network dependencies or new Tauri filesystem permissions.

Catalogue reloads now sequence their results and preserve preferences edited while a load is in flight. This prevents tag-order refreshes from resetting a newly selected sort or size. Two unit regressions cover these races.

## Optional interface theme

`features/customise/uiTheme.ts` owns the Light/Dark domain, context and document/native synchronization. App persists `ui_theme` through the existing optimistic settings writer; Rust validates exactly `light` or `dark`. No new table or migration is needed. Serialized `Window.setTheme` calls require only `core:window:allow-set-theme` and surface failures. `styles/dark-theme.css` scopes neutral interface styling to the selected mode. Section presentation derives a dark tint while preserving the saved swatch; Light uses the exact stored colour. Image rendering and authored Room/collection artwork remain independent. Tests use isolated debug catalogues and do not launch the release against live data.

## Portrait drag insertion feedback

`features/portrait-drag` owns transient drag sessions and grid hit testing. `PortraitDragProvider` records the source/session and clears on drag end, blur or Escape. `usePortraitInsertion` computes boundaries in the unscaled grid, independently of translated card hit boxes; capture handlers cover both the cards and their intervening whitespace. `SectionColumn` and `VirtualPeople` pass their existing grid geometry. Only the two gap neighbours receive a bounded CSS `translate`, with a 160 ms transition and reduced-motion handling. Permanent virtualization, dimensions and array ordering stay unchanged during hover. The native move APIs run only on drop; collection membership reorders remain separate from source-category ordering. Collection append limitations follow the existing API. No backend or schema changes, remote resources or additional capabilities.
