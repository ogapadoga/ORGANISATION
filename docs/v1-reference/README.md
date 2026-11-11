# ORGANISATION

## Resilient Notes recovery - 2 November 2026

Notes now validates recovery envelopes and nested note fields individually, preserves unreadable original data with actionable warnings, and retains conflicting drafts until their replacement copies are saved. Failed storage cleanup keeps the editor open and can retry without repeating an acknowledged save. Existing Notes storage keys/valid array entries, native revision checks and close flushing remain compatible. See [Notes recovery](docs/NOTES_RECOVERY.md), BUILD_REPORT and `evidence/notes-recovery.json` for the separately named build and verification limits.

## Durable restore recovery — 2 November 2026

Replacement restores now keep a flushed intent/commit record and matching previous database/media components, with startup recovery before database/demo initialization. Unsafe or uncertain paths and missing/empty catalogues with retained-work evidence stop safely. A resolved-library OS lock and native operation barrier protect the swap. See [Restore recovery](docs/RESTORE_RECOVERY.md), the leading BUILD_REPORT entry and `evidence/restore-durable.json` for the separate build and actual verification; the active old-build qualification does not qualify it.

## Bounded Import inbox Fill — 2 November 2026

The separate `src-tauri/target/release/organisation-bounded-intake.exe` build crops imported inbox images to their centered enclosing source region before the existing 620×800 Triangle Fill. PNG/alpha handling, original/source storage, duplicate review, changed-source checks, journal/retry transactions and gallery geometry are retained. No existing pictures/previews are regenerated. See the leading BUILD_REPORT.md entry and evidence/intake-bounded-fill.json for verification and interpolation limits. This build is separate from the normal/laptop executables and the active frozen qualification binary; that campaign does not qualify this new executable.

## Director’s Desk — 30 October 2026

Open **Director’s Desk** in the desktop sidebar to build visual project boards from linked portraits, reference pictures, notes, saved Notes copies, colour swatches, groups and labelled connections. Drag/resize items, select groups, Space-drag to pan and Ctrl-scroll to zoom. Boards save locally with independent persistent Undo/Redo, full-screen presentation and whole-board PNG/PDF export. Portrait IDs keep shared names/photos current; double-click opens the existing profile.

Full backups retain boards and references used only by history. Board deletion requires typed Delete, final confirmation and a verified safety backup; catalogue portraits and source/linked folders remain untouched. The minimal laptop edition keeps its three-column workflow. See [Director’s Desk](docs/DIRECTORS_DESK.md) for controls, export behaviour, recovery and limits.

## Laptop edition and workspace transfer — 28 October 2026

`ORGANISATION Laptop.exe` is a separate Windows edition for loading photos, editing names and arranging the three columns. It starts empty, fits the three columns into view and stores its own catalogue. Build it with `npm run build:laptop`; it leaves the root desktop EXE intact.

Use **Backup → Export workspace…** on the updated desktop to take existing portraits to the laptop, then **Transfer → Import three-column arrangement…** there. After working, export from the laptop and import the returned file through the desktop's **Import three-column arrangement…** action. The reviewed transfer includes photos, names, category order and row counts, updates stable IDs without duplicate portrait records, preserves matching desktop links/details and keeps desktop-only portraits afterwards. An automatic verified safety backup precedes every import. It does not propagate deletions or silently resolve simultaneous edits. Read [Laptop edition](docs/LAPTOP_EDITION.md) for the full workflow and scope.

## Drag selection and group actions — 28 October 2026

Drag from empty space on the portrait canvas to select a group. Drag any selected photo to move the selection together within a category or into another category. The bottom action bar also offers **Move selected**, **Delete selected** and **Done**. Right-click a selected portrait for the group menu; **Delete** opens a confirmation, **Ctrl+Z** undoes the whole move/deletion, and **Escape** clears selection. Ctrl-click toggles a portrait, Shift-click selects a range, Ctrl-drag adds a selection box and Ctrl+A selects the current matching roster in selection mode.

Box selection follows canvas zoom and can scroll at the edges to reach virtualized rows. Space hand-pan and the Zoom tool keep priority. Clear search/advanced filters for positional gallery dragging; collection dragging uses **Manual tag order**. Deletion goes to Recently Deleted for 30 days and leaves linked folders/source files untouched. The existing red border/fades on unlinked thumbnails remain visible alongside selection outlines.

## Full Studio upgrade — 27 October 2026

Open **Studio tools** in the portrait sidebar for Projects, Smart Rooms, a resumable photo import inbox, CSV import/export, offline colour search and Storage health. Portrait profiles now keep a labelled multi-photo album with separate crops and a selectable cover, several named folder links and ratings/decisions. Review adds 0–5 / P / R / U shortcuts, quick tagging, project-specific notes and optional auto-advance. **Ctrl+K** finds portraits, collections, projects, Smart Rooms and actions.

All ten additions reuse the local catalogue and recovery/backup systems. Schema 7 creates a safety copy before upgrading an existing schema-6 catalogue. The main canvas, existing categories/collections, photo appearance and linked folders keep their established behavior. Read [Studio tools](docs/STUDIO_TOOLS.md) for controls, review scope, CSV mapping, limits and recovery details. The canonical executable remains `ORGANISATION.exe` in this project folder.

## Navigator, portrait review and sidebar controls — 26 October 2026

The portrait canvas now has a **Navigator** in the lower-right corner. Click elsewhere in its map to move there, or drag the outlined view box to pan without changing zoom. Grabbing the box keeps the current grab position. The map shows category areas and the part currently visible; it avoids loading extra portrait images. Use the header's **Navigator** icon or the panel's × to show/hide it, and its **Size** slider to resize it. Arrow keys pan when the map is focused; Home performs Reset View. All, focused categories and Zen share the same camera.

Choose **Review portraits** in the header, **right-click a portrait → Review photo**, or **Review photo** inside its profile. Review fills the application window and uses the retained original photo when available; older records fall back to their saved thumbnail and are labelled **Thumbnail preview**. Left/Right or Previous/Next browse the current filtered roster in its current order. Home/End jump to the first/last portrait. **Show details** toggles name/tags; **Full screen** or F11 uses the full display. Escape or Close review restores the previous window state and catalogue position. Collection review follows that collection's local search, filters and sort. Reviewing does not edit photos, crops or records.

Drag the sidebar's right edge to choose a width from **180–420 px**. Double-click the edge to restore the original responsive width, or use its focused Left/Right keys (Shift for larger steps); Escape cancels a drag. The chevron beside **Catalogue** collapses the controls to a narrow rail and gives the canvas more room; use it again to expand. The sidebar stays aligned with the grid. Width, collapse state, Navigator visibility and Navigator size save locally across restarts.

## Reset View fits and centres the columns — 23 October 2026

**Reset view** now stops motion, exits the Zoom tool, fits the whole visible column group inside the usable canvas and centres it with at least **32 px** around the edges. Left/right margins match, as do top/bottom margins; additional space follows the group's aspect ratio. It works with All, Focus, Zen, manual Photos per row counts, empty/search results and resized windows. Repeated Reset gives the same result. Photo order, row counts, crops and aspect ratios stay unchanged.

Reset can zoom below the previous 100% minimum to show the complete roster. Ctrl-wheel and the Zoom tool continue smoothly from that overview, and saved canvas views capture the centred framing. **Right-click → Fit on Screen** retains its existing original-zoom/144 px home-frame behaviour. This supersedes the earlier Reset description that only returned scroll positions to the top without changing zoom.

## Bounded canvas movement — 23 October 2026

The portrait canvas now stops close to the roster instead of allowing several screens of empty travel. The original view retains its 144 px home frame, with at most 48 additional screen pixels per edge (less in very small viewports). Wheel, native scrollbars, Space-drag and momentum share these bounds; reaching an edge stops travel in that direction. Zooming out clamps the old position to the smaller field. Fit on Screen retains the original home frame. Reset uses the centred fit described above, with the same bounded extra travel around its adaptive frame. This supersedes the earlier two-screen pan allowance.

## Catalogue tools — October 2026

Open **Catalogue tools** from the portrait sidebar for Undo/Redo, 30-day Recently Deleted, reviewed bulk editing, advanced/saved filters, folder health/repair, duplicate review, saved canvas/collection views, comparison/shortlist, custom profile fields and PDF/PNG contact sheets. Use **Select portraits**, Ctrl/Shift clicks, rectangle selection and Ctrl+A to prepare batches. Ctrl+Z undoes a catalogue operation outside text fields; Ctrl+Y/Ctrl+Shift+Z redo it.

The new workspace is local and included in portable backups. The first upgrade from schema 5 creates a SQLite safety copy. Linked folders and original import files are preserved. See [Catalogue tools](docs/CATALOGUE_TOOLS.md) for usage, recovery/retention behavior and export limits, and the latest [Build report](BUILD_REPORT.md) for verification.

## Zen Mode

Choose **Zen Mode** in the portrait header or press **F11** to place the Windows app in fullscreen and give the complete window to the portrait catalogue. The sidebar, main header and footer disappear while the current All/Blush/Powder/Cream view, search result, selection, scroll positions and thumbnail size remain in place. Portrait profiles, folder opening, right-click actions, **Ctrl + mouse wheel** sizing and **Space + drag** panning continue to work.

Press **F11** again, press **Esc** when no editor or popup is open, or use the faint **Exit Zen** control in the top-right corner to return to the previous window. Escape closes an open profile, menu or editing mode before it exits Zen Mode.

## Adding portraits and resizing

Right-click a portrait or empty space inside Blush, Powder or Cream and choose **Add Portrait**. The add form starts in the column you clicked. The section's **…** menu offers the same action. The main toolbar no longer has the gold Add portrait button or thumbnail-size slider. **Ctrl + mouse wheel** still changes photo size and saves it for next time.

## Column colours

In **Customise → Column colours**, each of the three columns has a **Choose from 36 pastels** button. Pick a named shade to update that column immediately; the selection saves across restarts. Use the colour swatch or hex field for any other colour. The chooser stays compact until opened.

## Portrait profiles

Single-click a portrait's photo or name to open its profile: a larger saved photo, its name in Woodford Bourne, and all assigned tags. Click a tag to open that themed collection. **Escape**, **×**, or **Close profile** returns to the same gallery position. Profiles work in the three-column catalogue, focused categories and every themed collection, including collections entered from Room.

Use **+ Add Tags** inside the profile to search and select existing tags or create a new tag. Uncheck a tag to remove its membership, then choose **Apply** to save and return to the refreshed profile. Cancel or Escape returns without applying membership changes. New tags themselves are created immediately, as indicated in the picker.

The single-click action waits for your Windows double-click interval so **double-click still opens the linked folder**. The folder icon works immediately. **Enter** on a focused portrait opens the profile immediately; **Ctrl+click** selects without opening it. Holding **Space** over the catalogue temporarily activates panning. Photo Installation, Name Editing and Folder Linking modes keep their existing interactions while enabled. Tag assignment uses the existing catalogue record and leaves photos and linked folders untouched.

## Room

Click **Room** in the portrait header to explore your themed collections as a gallery of doorways. Each doorway uses the collection's current palette and heading font and shows its portrait count. Click anywhere on a doorway, or focus it and press Enter, to enter. **← Back to Room** returns to the gallery with your Room search and scroll retained. Search by collection name or theme; use **Tags** to create, rename, assign people or manage collections. Room is also available from Tags, Customise and collection pages. Newly created tags appear automatically; existing photos, folder links and memberships are shared, not copied.

## Tags and themed collections

Open **Tags** in the portrait header to create a collection. Each person can belong to many tags across Blush, Powder and Cream; tag pages display the original records, so edits and folder links stay shared. Your original columns remain available through **← Portraits**.

- On a card, use the **◇** tag button or **right-click → Manage tags**. The portrait editor also includes a searchable multi-select tag picker. Type a new tag name in that picker to create it.
- In the neutral Tags Hub, **Add tag** creates a named collection with an optional description and a theme. Search by name or description, sort, pin favourites, and choose how many tag chips appear on cards. Clicking a chip opens that collection.
- Use **Tag people** in the Hub to select people and add/remove several tags. Inside a collection, **Assign people** adds or removes its membership across selected people or all search results. Unrelated memberships stay intact.
- Tag pages offer name/notes search, original-column and secondary-tag filters, name/date/column/manual sorting, and an independently saved view size. In Manual tag order, drag cards to reorder this collection without moving their original columns.
- **Theme** opens a live editor for colours, fonts, frames, photo overlays/aspect, spacing, density, motifs, texture, source indicators, and motion. Apply/reset a preset, copy another tag’s theme, duplicate a theme, or save a named local preset. Preview edits affect this tag only after **Save changes**; Cancel discards them. Explicitly saved reusable presets remain available.
- In the Tags Hub, drag a whole collection box or its preview to arrange it. A gold marker shows whether it will land before or after the target. Dropping automatically selects **Manual order** and saves the arrangement, including the position of pinned boxes. Clear search and turn off **Pinned only** before arranging. Other sort modes still put pinned tags first.
- Hub **More** offers theme editing, empty tag duplication, merge, **Move earlier**, **Move later**, and deletion. Merge/delete require confirmation and never delete portraits or linked folders.
- Tag pages retain card actions, folder opening, and the three **Editing modes** (photo installation, names, folder linking).

The ten offline presets are **Lunar Ritual, Crimson Cathedral, Gothic Manor, Celestial Archive, Luxury Editorial, Soft Romantic, Corporate Intelligence, Data Vault, Earth Archive, and Minimal Monochrome**. Their headers, typography, frames, density, decoration and interaction differ. Names do not control styling: any tag can use any preset.

Existing catalogues start with an empty Tags Hub; no tags are inferred or automatically assigned to people. All tag definitions, memberships, themes, custom presets, pins, order and view preferences live in the same local SQLite database. The first version-3 upgrade creates a `catalogue.backup-v3-tags-….sqlite3` backup before the additive version-4 migration. The existing whole-data-directory backup/restore procedure includes tags and themes.

## Section switcher

The **All / Blush / Powder / Cream** control uses a wide lavender pill with a pale selected tab, matching the supplied reference. Choose a category to fill the catalogue width; choose **All** to return to three columns. The switcher adapts to the available middle-column width without covering the search or thumbnail controls.

## Portrait zoom and panning

Hold **Ctrl** and scroll the mouse wheel over the portrait catalogue to zoom from **72–1600 px**. The Blush, Powder and Cream panels act like one flat image: their pastel backgrounds, headings, gaps, portraits and names all grow and move together. Portraits keep their original rows and columns. Zoom follows the pointer where the canvas has room to scroll, and the saved zoom level remains after restarting. Hold **Space** to show an open hand, then drag to pan the entire page horizontally or vertically; the hand closes while dragging. At the 72 px fit size, ordinary scrolling remains independent in each column. The zoom and hand tool also work in a focused category and Zen Mode. Boards covers keep their own layout.

## Folder Linking Mode

The **Folder Linking Mode** switch sits below Name Editing Mode on Portraits and Boards. Turn it on, hover a thumbnail until its green outline and **Link folder** cue appear, then click the thumbnail. The native Windows folder picker opens; select a folder to link it to that card. Click the same thumbnail again to change its link. Cancelling the picker leaves the existing link in place. The footer identifies the hovered card.

The mode works in the three-column catalogue, focused categories and Boards. Card action buttons, search fields and open dialogs keep their usual behavior. Press **Esc** or switch the mode off to exit. Photo Installation, Name Editing and Folder Linking are mutually exclusive and all start off after restart. The selected link persists locally; only the linked folder path and its status are changed. The app never moves, renames or deletes the selected folder or its files. Verification: `node scripts/native-folder-linking.mjs` against an isolated 1,000-record Windows catalogue with the real native folder picker.

## Name Editing Mode

The **Name Editing Mode** switch sits directly below **Photo Installation Mode**. Turn it on and hover over a portrait name. Its text turns red and is selected automatically; start typing to replace it without clicking. The existing Woodford italic name font is retained. Board cards use the same mode to edit their visible display title while preserving their separate full record name.

Press **Enter** to save or **Esc** to cancel the current edit. Clicking elsewhere also saves a valid changed name. An unchanged hover makes no database write. Once typing starts, moving the pointer to another card cannot redirect the edit. A virtualized row scrolling out of view saves its pending valid name. Empty or overlong names are rejected; a failed Enter save keeps the text for retry.

The photo, name and folder modes are mutually exclusive and all start off after a full restart. Press Esc again when no name is being edited, or turn the switch off, to leave name mode. Search and other text fields keep their focus; click outside a text field before hovering names. Names save locally without changing photos, notes, linked folders, ordering or other records. Verification: `node scripts/native-name-editing.mjs` against an isolated 1,000-record Windows catalogue.

## Photo Installation Mode

Turn on **Photo Installation Mode** in the catalogue header. Copy a screenshot (for example, with **Win+Shift+S**), return to ORGANISATION, hover over the thumbnail until its gold outline and **Ctrl+V** badge appear, then press **Ctrl+V**. No selection click or crop popup is required. Repeat on another thumbnail to install the next photo. The footer identifies the destination and reports saving; a confirmation appears after each successful save.

Works with human portraits and Boards cover images, including empty thumbnails, search results and focused categories. Portraits fill the existing **31:40** frame; use the card's **Adjust thumbnail** action afterward to reposition the retained original image. Boards keep their landscape frame and centre the image. Names, notes, linked folders and ordering are retained.

Press **Esc** or switch the toggle off to exit. The mode starts off after restarting the app. A paste already accepted finishes saving to the original hovered card even if you move the pointer or turn the mode off. Wait for a save to finish before pasting another image. Text paste in search/edit fields and the crop popup keeps its usual behavior; click outside a text field before targeting a thumbnail. The clipboard is read only when you press Ctrl+V over a highlighted thumbnail, and invalid clipboard content preserves its existing photo.

All image processing stays local. The feature uses the existing validated clipboard/crop importer and app-owned storage without new permissions or a database migration. Verification: `node scripts/native-photo-installation.mjs` against an isolated 1,000-record Windows catalogue.

## Customise

Open **Customise** using the sliders icon in the Portraits header, or **Settings → Customise colours and appearance**. The page contains the three real category colours, heading/body font selectors, thumbnail overlay controls, and thumbnail radius/shadow sliders. Changes appear immediately and save automatically to the existing local SQLite settings. Slider writes are coalesced and flushed when interaction ends, when navigating and on normal window close.

Playfair Display and Inter are bundled offline and are the defaults when no font preference is saved. Tenez Test branding and dedicated Woodford portrait/board title fonts remain separate. New thumbnail preferences default to a 22% peach-pink tint, square corners and 8% shadow. Tint, radius and shadow affect display only, including the small crop preview; the crop workspace, saved images and exports keep their original pixels. Turning the overlay off retains its colour and strength.

Colours use the exact stored hex values by stable category ID. The old display-only substitution of default swatches is removed so the controls and actual backgrounds agree. No category colours are automatically rewritten. Font licences are bundled under `public/font-licenses/`. Feature verification: `node scripts/native-customise.mjs`.

A Windows-first, offline portrait catalogue and folder launcher, built with Tauri 2, React 19, TypeScript, Vite 8 and SQLite.

The app opens to three independently scrolling pastel sections: Blush, Powder and Cream. Select a section in the toolbar or click its heading to fill the content area below the header with that category. Select ALL to restore the three-column catalogue. Selecting the active category again keeps it focused. Each category remembers separate overview and focused scroll positions during the session; changing the search resets both positions to show the matching results. Search, selection and thumbnail size survive category switches, and the extra width adds portrait columns rather than enlarging the thumbnails.

The latest reference redesign uses a warm off-white header, rounded pink/blue/butter-cream panels, tall 31:40 portraits and compact italic names. The embedded Tenez Test title remains within the middle column; portrait names retain Woodford Bourne PRO Bold Italic. Section overflow menus provide Add, Focus and Settings. Search reports matching/total counts within the current view. Category backgrounds display their saved colour values directly; catalogue data is preserved.

## Run the Windows application

- Executable: `src-tauri\target\release\organisation.exe`
- Installer: `src-tauri\target\release\bundle\nsis\ORGANISATION_0.1.0_x64-setup.exe`

Requires Windows 10/11 x64 with Microsoft Edge WebView2 Runtime installed. The installer does not download a runtime; application functionality remains offline. The build is unsigned.

## Using your catalogue

1. Choose **Add portrait**, enter a name and select a section. A thumbnail and linked folder are optional.
2. **Choose thumbnail** opens the native image picker. JPG, PNG and WebP are supported, up to 32 MB and 8192 × 8192 pixels. The app creates its own resized copy; the original is never changed.
3. **Browse folder** opens the native folder picker. You can also enter an unavailable path and keep the link for later.
4. Click a card to select it. Double-click it, press Enter, or use its folder action to open the linked folder in Explorer.
5. Right-click, press Shift+F10, or use the card's `···` action for editing, thumbnail replacement, relinking, copying the path, moving and deletion.
6. Drag onto another card to insert before it; drag onto a section background to append. **Move earlier**, **Move later**, and **Move to…** provide keyboard alternatives. Clear search before reordering; moving between sections is also available through Edit.
7. Search matches names and notes without case sensitivity. Ctrl + wheel adjusts portraits from 72 to 1600 px and saves automatically; Space + drag pans around enlarged photos.
8. Settings let you rename the three sections, change or restore their colours, and toggle folder actions.

**Deleting a portrait card never deletes its linked folder or files.** It removes the database record and its app-managed thumbnail only. Missing folders are marked quietly; reconnect the drive or use Relink Folder. Broken thumbnails fall back to initials.

## Adjust Thumbnail Photo

Right-click a human portrait (or open its **…** menu) and choose **Adjust thumbnail**. **Replace thumbnail** opens the same editor. In **Add portrait** or **Edit portrait**, use **Adjust thumbnail…**.

Copy a screenshot or picture, open the popup, and press **Ctrl+V**. The large photo workspace is focused automatically. You can also click it and paste, right-click it for **Paste image**, or use the visible **Paste image** / **Choose image** buttons. Image file drops use the same local validation and import pipeline. Normal text paste remains available in the percentage input.

Drag the image, scroll to zoom, adjust the slider/percentage, or drag any corner handle to resize the locked **31:40** crop. Fit keeps the whole image on a neutral background; Fill prevents empty edges. Rotation, flips, arrow-key nudging and Reset update the preview immediately. **Done** saves a new thumbnail and retained full-resolution source plus crop settings; **Cancel**, **×**, and **Escape** preserve the previous saved image. In Add/Edit Portrait, Done returns a draft and the parent **Save portrait** commits it.

File imports support JPG/PNG/WebP up to 32 MB and 8192×8192 pixels. Clipboard imports support Windows bitmap and PNG image data. Working previews are bounded to 1600 pixels; final thumbnails are rendered from the retained source at 620×800. Older thumbnails can be adjusted using their existing cached image, but original detail absent from that cache cannot be recovered without importing the original again. All processing and storage stay on this PC.

Run `node scripts/native-crop.mjs` after building the debug executable for the isolated native crop suite, including actual Windows clipboard images and native file selection. Run native suites sequentially.

## Boards category page

Use the folder icon in the Portraits header to open the additional Boards category. **‹ Portraits** returns to the existing catalogue with its focus, selection and scroll state retained. Startup still opens Portraits. The Boards settings button renames the category.

**New item** opens the shared editor with a full name, separate short display title, cover image, linked folder and notes. Three-word titles display in uppercase, centred over the cover using locally bundled Woodford Bourne Pro Bold. Search matches names, display titles and notes; Recently updated sorts real timestamps. Choose **Manual order** to drag cards or use Move earlier/later in the context menu. Double-click, Enter, and the folder button use the same safe Windows folder service as portraits. Deleting a board removes only its record and app-owned cover.

The page starts empty: the reference's twelve sample labels are used only by `node scripts/native-boards.mjs` in a separate test catalogue. The bundled pastel SVG covers are replaceable placeholders, not the reference's unavailable source photographs. Choose local JPG, PNG or WebP cover files for photographic cards. Missing covers fall back to a pastel image; missing folder paths remain stored and can be relinked.

Schema migration 002 adds `board_items` without changing portrait tables or rows. Before upgrading a v1 catalogue, the existing SQLite backup mechanism creates `catalogue.backup-v1-<uuid>.sqlite3` beside the database. The migration is transactional. Back up the entire data directory as usual.

## Local data and backup

The release executable includes **100 locally stored photo placeholders**, with fictional names, across Blush (34), Powder (33), and Cream (33). An empty catalogue receives them once at compact 72 px density. Existing catalogues are preserved, and deleted examples stay deleted. These are normal editable cards without linked folders. The standalone executable and installer both include the images; neither needs the repository or internet access. See `demo/README.md` for photo credits and details.

Production data lives in `%LOCALAPPDATA%\com.local.organisation\`:

- `catalogue.sqlite3` — catalogue, sections and settings;
- `thumbnails\` — app-owned image derivatives;
- SQLite WAL/SHM sidecars while the app is running.

When a packaged Windows launcher redirects AppData, the app resolves the actual location of the opened database and uses its adjacent thumbnail directory. In that case Windows may store the files under that launcher's package `LocalCache\Local` directory.

Close ORGANISATION before copying the whole data directory for backup. Linked folders remain in their original locations and should be backed up separately. Restoring the catalogue does not restore the original linked folders.

## Development

Prerequisites: Node.js 24 LTS, a compatible stable Rust toolchain, Visual Studio C++ build tools / Windows SDK, and WebView2. This build used Node 24.13.0 and Rust 1.94.0. Exact npm versions and Cargo.lock are included.

```powershell
npm ci
npm run tauri -- dev
```

A browser-only `npm run dev` serves the frontend, but native data and dialogs require the Tauri host. There is no browser mock database in the production UI.

```powershell
npm run check
npm run test:rust
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run tauri -- build --debug --no-bundle
npm run test:native
npm run test:native -- 10000
npm run build:desktop
```

`./scripts/check-phase.ps1 -Phase 'description'` runs formatting, ESLint, TypeScript, Vitest, the frontend build, Rust tests and the native development build, stopping on failure. Native integration tests launch the actual executable through WebView2 debugging in an isolated test catalogue, open test folders in Explorer and test clipboard output. They never use your production catalogue.

## Development fixture

Build the debug application first, then run:

```powershell
npm run seed -- 1000
# Also supported: 50, 250, 10000
```

Each run creates a separate `test-data/seed-...` catalogue. Fixtures use local initials and require no external images. The fixture code and data-directory override are excluded from release builds. Existing records are never cleared by the seed utility.

## Project structure

- `src/components/` — cards, virtual rows, dialogs and toolbar.
- `src/state/` — transient UI state, persistence coordination and visible-folder checks.
- `src/services/` — typed IPC, native dialog and clipboard calls.
- `src-tauri/src/repository.rs` — SQLite CRUD/settings; `ordering.rs` handles transactional moves.
- `src-tauri/src/folders.rs` — bounded validation and Windows folder opening.
- `src-tauri/src/thumbnails.rs` — bounded decoding and safe owned-copy cleanup.
- `src-tauri/migrations/` — versioned schema migrations.
- `evidence/` — native test reports, screenshots and safety inspection.
- `BUILD_REPORT.md` — final build results and verification limits.

The original requirements remain in `docs/`, `AGENTS.md` and `CODEX_EXECUTION_PROMPT.md`. The supplied reference remains unchanged in `reference/organisation-reference.png`.

## Scope and verification limits

OS folder dragging into the app is not enabled in this MVP; native Browse and card drag/reorder are supported. AVIF is not enabled. Physical external-drive removal was simulated with unavailable drive paths, without disconnecting the user's devices. Native picker opening was observed; the Windows automation helper could not reliably complete the owned image-dialog selection/cancel round trip. The image and folder operations themselves are covered by native integration tests.

### Light and Dark interface

Use **Dark mode** at the top of the portrait sidebar, or **Customise → Interface theme → Dark**. The charcoal/grey theme is saved locally and remembered after restarting. Choose **Light** to restore the original interface and exact column backgrounds. Photos, saved column colour swatches and each collection’s authored artwork retain their colours.

### Drag insertion preview

Drag a portrait toward the gap between two portraits: its two neighbours slide apart and a line marks the insertion point. Release to commit the move, or press Escape/cancel the drag to restore the preview without changing the saved order. The preview works in the main catalogue and manually ordered collections, scales with the canvas and respects reduced-motion settings. Search, selection and Zoom tool restrictions still apply.
