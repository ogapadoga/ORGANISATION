# ORGANISATION Laptop

This separate Windows x64 edition is for loading photos, editing names and arranging the three-category roster away from the main desktop. It opens with an empty catalogue and all three columns fitted into view. It keeps JPG/PNG import, filename-based names, photo installation/paste/cropping, name/folder modes, drag/reorder and cross-category moves, grouped selection, protected portrait deletion, Undo/Redo, row counts, column colour choices, search, Dark Mode, zoom, pan and Navigator. Advanced page destinations and single-category focus are absent. Category deletion is disabled in this edition so the three slots remain available.

The laptop executable uses application identifier `com.local.organisation.laptop` and separate local application data. The normal desktop edition retains `com.local.organisation`. Copying either executable does not copy its saved catalogue. Both editions are offline; transfer is explicit through a file.

## Work on existing desktop portraits

1. Open the updated desktop `ORGANISATION.exe`. Go to **Backup → Export workspace…** and choose a new `.organisation-backup` filename.
2. Copy that file and `ORGANISATION Laptop.exe` to the laptop.
3. In the laptop app, open **Transfer → Import three-column arrangement…**, select the file, review the preview, acknowledge the automatic safety backup and click **Import arrangement**.
4. Load/change photos, change names and drag portraits into the desired categories and order. Set **Photos per row** explicitly if you want the same row breaks on different screen sizes; Auto adapts to the screen.
5. Choose **Transfer → Export workspace…**, save a return file and copy it back to the desktop computer.
6. In the updated desktop app, choose **Backup → Import three-column arrangement…**, review and acknowledge the safety backup, then **Import arrangement**. Press **Reset view** to frame the resulting roster.

To start a new collection instead, begin directly in the empty laptop catalogue, import your JPG/PNG files and follow steps 5–6.

## What the targeted import changes

- Stable portrait IDs determine matches. Incoming names, cover photos/crops, category membership and order replace those properties on matching desktop portraits. New IDs add portraits. Repeating an import does not add duplicate portrait records. Names alone are never used to guess a match: begin with a desktop export when editing existing people.
- Matching desktop folder links, notes, tags, album entries, ratings, projects and custom details are preserved. New portraits retain their exported default folder reference and notes. Additional desktop information is not replaced by the laptop's copy.
- Incoming portraits appear first in their exported order in each category. Desktop portraits absent from the transfer remain afterwards in their previous relative order. Removing a laptop portrait does not delete it on the desktop.
- Explicit photos-per-row preferences travel with the arrangement. Category labels/colours, other desktop appearance settings, camera position and unrelated workspaces remain local. Position means category and grid order, rather than arbitrary pixel coordinates. Auto row breaks and physical photo size can differ with screen dimensions; canvas zoom does not reorder the grid.
- Photo copies are included in the archive, including retained originals used by imported cover crops. A required missing/unsafe photo or an ID currently in desktop Recently Deleted blocks the batch. Restore that deleted ID first, or remove it from the incoming laptop workspace. Three category slots must exist in both catalogues; they may be renamed.
- Every import validates the archive and creates a verified safety backup before applying an atomic database transaction. Portrait changes join one Undo scope; row preferences are settings rather than history items. Full safety-backup restoration also restores settings. Close waits for accepted backup/import/export tasks.

This is a one-way, reviewed import. It does not automatically resolve simultaneous edits made on both computers: incoming names/photos/order win for matching IDs. Work from a recent export and review the return file. Full **Replace** and **Merge missing items** remain separate desktop backup operations; use **Import three-column arrangement** for this workflow.

## Files and folder safety

External folder contents are never copied or changed. A link to a desktop-only path can appear unavailable on the laptop; its path is retained. Original image files remain untouched. The export uses the existing verified full-backup container and can include other workspace data when created by the desktop, but targeted import applies only the portrait arrangement and row preferences described above. Do not use full Replace when only bringing back the laptop arrangement.

## Build and verification

`npm run build:laptop` builds the separate release executable using the `laptop` Cargo feature and `src-tauri/tauri.laptop.conf.json`. It does not overwrite the root desktop executable. `npm run build:laptop -- --debug` puts an isolated-test binary under `test-data/laptop-bin/`. A laptop-feature build refuses to launch with the desktop application identifier. No runtime dependency, database schema or broad filesystem capability was added.

`scripts/native-laptop-transfer.mjs` exercises both debug editions with separate temporary catalogues and blocked networking: verified UI export/import, empty three-column laptop, editing/dragging, cross-category movement, PNG filename import, row preferences, portable photos after removal of test originals, desktop preservation, repeated import, corrupt-archive rejection and process restart. Rust tests add crop-byte portability, metadata preservation, Undo/Redo and rollback checks. See the current BUILD_REPORT.md for exact results and executable hashes. These checks do not open the live user catalogue or certify installation on a second physical computer.
