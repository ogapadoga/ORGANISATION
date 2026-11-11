# Catalogue tools

Open **Catalogue tools** from the portrait sidebar. The existing catalogue, categories, Room collections, photo editors, linked folders and canvas remain available. The tools use the same local database; they do not create a separate catalogue or require an online account.

## Undo and Redo

Use the sidebar buttons, the tools header, **Ctrl+Z**, **Ctrl+Y** or **Ctrl+Shift+Z**. Keyboard shortcuts leave native text editing alone when an input has focus and do not act behind open dialogs. Undo history lists the last 100 recorded catalogue operations, retained for up to 30 days and across restarts. Bulk edits and merges are one operation. A new edit after Undo discards the Redo branch.

History records portrait metadata, photos/crops, category edits, tag definitions and memberships, custom fields/values, shortlist, saved views, boards and theme presets. Search, scroll position, routine folder checks, profile opening and preference sliders do not fill the catalogue journal. Feedback notes retain their existing revision workflow. Backups are separate from Undo.

## Recently Deleted

Deletion now has two separate steps: first type **Delete** exactly (capital D, no extra spaces), then click **Continue to confirmation**. The final dialog shows the deletion scope and its existing confirmation controls. Typing the word does not perform a deletion. Cancel, Escape or the close button at either step leaves the records intact, and reopening starts with an empty word field. This per-operation intent check is not saved as a new account password. Category/collection **Delete all** also retains its existing native-validated deletion password, acknowledgement and safety backup.

The same word check protects single portrait/board cards, selected/bulk portraits, duplicate merges that remove portrait records, permanent recovery removal, category/tag deletion, backup/feedback deletion, saved view/custom-field removal and Studio project/Smart Room/album-photo removal. Ordinary editing, navigation and folder-link opening keep their existing controls.

Deleting a portrait moves its record, photo/crop references, tags, custom values and shortlist membership to **Recently Deleted** for 30 days. Restore to the original category or choose another existing category. The linked Windows folder is never deleted or altered. Recovery items include their expiry date in UTC; expired items are pruned when the catalogue opens.

**Delete permanently** requires a separate confirmation and clears the catalogue's entire Undo/Redo history. It removes only an unreferenced app-managed photo copy; original import files, linked folders and existing backup archives remain untouched. A portrait ID conflict or invalid recovery data makes restore fail without replacing a current portrait or removing its recovery item.

## Selection and bulk editing

Drag from empty canvas space to begin box selection directly, or turn on **Select portraits** for click selection. Click a card to toggle it, Ctrl+click to toggle, Shift+click for a range in display order, or Ctrl/Shift-drag another box to add to the selection. **Ctrl+A** selects all matching records in the current roster, including virtualized cards outside the viewport. Selection rectangles follow the scaled canvas and edge scrolling includes unmounted rows without rendering every portrait. Space hand-pan and the Zoom tool keep priority over rectangle selection. Escape cancels a live rectangle or clears an idle selection; Done clears selection and returns to ordinary browsing.

Drag any selected portrait to move the selected group as one ordered block. A gap marker previews the insertion point. The group can move within one category or across categories, including dropping onto an empty category. Clear search/advanced filters for positional gallery dragging. A themed collection must use **Manual tag order** for dragging; its group reorder changes only that collection's membership order. The bottom action bar and the selected-portrait context menu also offer category moves, even when positional dragging is unavailable. A group move has one Undo and preserves each portrait's photos, tags, names and folder links.

Use **Delete selected**, press **Delete** away from an editing field, or right-click a selected portrait and choose the group deletion action. Type **Delete** in the first dialog, continue, then review and confirm in the second dialog. The operation freezes selected IDs and shows their count/sample names; Cancel changes nothing. Confirm moves only that selection to Recently Deleted for 30 days, with one Undo for the entire deletion. User folders and original source files remain untouched. The existing password on category/collection **Delete all** is unchanged.

Choose **Edit N selected** or **Bulk edit**. The paginated list can also select all matching records or clear selection. Review the exact count before committing a category move, numbered names, appended notes, tag additions/removals/replacement or custom field values. A batch is atomic and undoable. The batch limit is 10,000 distinct portraits. Moving to Recently Deleted also requires review; protected category/collection Delete all retains its password, exact scope and safety backup.

## Advanced filters and saved filters

Combine search with photo presence, last checked folder status, added date, unnamed/dummy names, no tags, all/any selected tags, shortlist and custom field text. Search includes names, notes and custom values. Filters affect the main portrait roster and themed collection results; they do not change stored memberships or order. Folder filters use the last check, so refresh them under **Folder links** after reconnecting a drive.

Use **Save this filter…** to name a reusable search/filter combination. **Saved views** contains both filters and full views. Clear filters and search to return to the unfiltered catalogue.

## Folder link health and repair

**Folder links** shows linked paths and their status. Check the shown links, with at most four checks in flight, or stop a scan. Missing folders, disconnected drives, permission failures and unchecked/timed-out paths stay stored.

For a moved parent folder or changed drive letter, enter the old root and choose a new root. **Preview repair** lists each old and proposed path. Choose the links and review the count before applying. Paths must be absolute; matching respects path boundaries. No files or folders are moved. Stale links cause the batch to roll back; Undo restores all previous links together. Check the repaired destinations afterwards.

## Duplicates

Scan for exact stored-image matches and repeated folder links. Optionally include similar-looking images using a small image fingerprint; this is an approximate visual suggestion, not face identification. Unsupported or unavailable images are counted as skipped. The scan uses only stored app images and link metadata and never traverses linked folders.

Review a group, choose the primary portrait and compare before merging. The primary keeps its name, photo and folder; tags are combined, missing custom values filled, and other names/paths/notes retained in notes. Other portraits move to Recently Deleted. Undo restores the whole merge. Nothing is merged or deleted automatically.

## Saved canvas views

Save a named view after arranging the roster. It captures category/collection, search, filters, zoom and logical canvas position. Collection views also capture source/secondary filters, sort and display size. Save, reopen, replace with the current state or delete a saved view from **Saved views**. A deleted collection is reported instead of silently opening an unrelated one. Invalid saved geometry is rejected.

## Compare and shortlist

Select two to four portraits and open **Compare / shortlist** for larger side-by-side photos, names, tags, folder paths and custom values. Cycle through candidates with the navigation controls. Add/remove portraits from the persistent shortlist here, in Bulk edit or in their profiles. Up to 1,000 portraits can be shortlisted; shortlist filtering and export are available.

## Custom profile fields

Create up to 50 **Text**, **Number** or **Date** fields under **Custom fields**. Names are unique and up to 50 characters. Rename a field later; its type stays fixed to protect existing values. Edit values in a portrait profile or as a reviewed bulk batch. Text is limited to 2,000 characters; numbers must be finite; dates use valid YYYY-MM-DD values. Invalid saves retain the draft. Deleting a field and its values requires confirmation and can be undone.

## Contact sheets

Export the entire catalogue, a category, collection, current selection or shortlist as an offline **PDF** or single-page **PNG**. Choose A4/US Letter, 150/300 dpi, photos across/rows, title, names and tags. Preview the first page before saving. Prefer stored originals when desired; an available thumbnail is the fallback. Unavailable photos get a labelled placeholder and a reported count.

PDF supports up to 100 pages; the UI limits the encoded export to 50 MB. PNG requires the selection to fit one page. Increase density or reduce selection for larger catalogues. Text is rendered with bundled fonts and rasterized with the page, preserving appearance and Unicode. Export requires a new destination filename; it never overwrites an existing file. Native window close waits for accepted catalogue batches and exports to finish.

## Storage and backups

Schema 6 adds journal, recovery, custom field, shortlist and saved-view tables through a migration. Opening a schema-5 catalogue first creates a readable `backup-v5-tools-*.sqlite3` safety copy beside it. Existing portrait rows, photos and folder paths are preserved. No schema is dropped/recreated in production.

Full portable backups include the new tables, managed photos used only by Trash/Undo, and active/undo-only Room backgrounds. Replace restores the complete workspace. Merge preserves current portrait IDs and imports missing portraits, corresponding field values/shortlists, compatible field definitions, saved views and recovery items. Incompatible same-name field types stop the merge without partial database changes. As before, linked external folders are references, not copied folder contents. Nothing uses telemetry, cloud content, remote fonts or runtime network services.

## Validation

See the latest entry in `BUILD_REPORT.md` and `evidence/catalogue-tools-native.json`, `evidence/toolkit-scale-native.json`, frontend/Rust logs and existing canvas/menu regression reports. Native scripts use isolated debug catalogues; they must not target a real user catalogue. Release builds intentionally ignore the debug data-directory override.
