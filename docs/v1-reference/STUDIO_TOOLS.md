# Studio tools — 27 October 2026

Open **Studio tools** in the portrait sidebar. The catalogue canvas, columns, hand pan, zoom, Navigator and existing Catalogue tools remain available. **Ctrl+K** opens Quick search from any main page; search a portrait, collection, project, Smart Room or action, use arrows/Enter, or click a result. Close an existing editor before opening Quick search.

## Portrait albums and folder links

Open a portrait profile. **Photo album → Add photo** opens the existing offline thumbnail editor: choose/paste an image, crop/position it, rotate/flip it and adjust its colour, then Done. Each album photo has its own retained original, crop and preview. Name it in its label field, use **Crop / colour** to edit it later, or **Use as cover** to display it in the main catalogue. Editing an album photo that is the current cover updates the catalogue too. The previous cover is retained when adding an album or switching its cover. Choose another cover before removing the current one. Removal uses confirmation and catalogue Undo; referenced media remains recoverable through history/Trash.

Under **Named folder links**, give a link a label and choose its folder using the Windows picker. Each link can be opened separately. **Make default** selects the folder used by the main catalogue's double-click/folder action and preserves an existing unnamed default as Previous default. Removing a named link removes its reference only. No linked folder is created, moved, renamed, overwritten or deleted.

## Ratings and fast review

The profile and fullscreen review expose ratings **0–5** and **Pick / Reject / Undecided**. Zero means unrated. During review, **0–5**, **P**, **R** and **U** perform these actions outside text/select inputs. **Auto-advance** moves forward only after a successful decision save; moving to another person while a save finishes cannot redirect its target. **Quick review tag → Add tag** adds an existing tag without replacing other memberships. Rejection marks a record; it does not delete it.

Review from the main catalogue or a normal collection uses catalogue ratings. Review opened from a project, or a Smart Room constrained to a project, uses that project's ratings/decisions/notes. The scope is labelled. Existing arrow/Home/End navigation, original-photo fallback and window/camera restoration remain in use.

## Project workspaces

In **Projects**, create/select a project, edit its name and notes, and use **Choose portraits**. Search candidates, select matches or check individual records, then explicitly save the membership count. The underlying people are shared; each project stores its own selection order, ratings, decisions and notes. Earlier/later arrows save project order. Search and decision/minimum-rating filters narrow the review roster. **Review these portraits** starts with that displayed order and scope. Review notes save on leaving their field; the project details form has an explicit Save button. For large selections, candidate lists and project rosters are paginated.

Deleting a project requires confirmation, removes its workspace only and is undoable. Removing a portrait from a project does not delete the catalogue portrait. Another project's decisions remain independent.

## Smart Rooms

In **Smart Rooms**, create a named, coloured doorway with live rules: name/notes query, minimum rating, decision, all/any selected tags, last checked folder status and an optional project. A project rule uses only its members and project decisions. Without a project, global catalogue decisions are used. Counts and results update from current records rather than copying memberships. Folder availability uses the last native check; refresh links in Catalogue tools when reconnecting a drive.

Smart Room doorways also appear in the existing **Room** directory. Open a doorway to browse/review its matches, edit its rules/colour or confirm deletion of the definition. Existing manually tagged collections and their authored themes remain separate and unchanged. A deleted referenced project produces an empty matching scope until its rule is edited.

## Photo import inbox

New intake previews use a centered enclosing source crop before the existing proportional 620×800 Triangle Fill and PNG writer. Extremely thin accepted images therefore do not resize their discarded source regions into huge intermediates. Alpha/source behavior and stored crop metadata are retained. Only future imports use the helper; no existing images are rewritten. Integer crop alignment and filter context can change interpolation slightly; source images are unchanged.

Choose a folder and destination category under **Import inbox**. A scan reads only regular JPG/JPEG/PNG files directly in that selected folder (no recursive/default linked-folder scan). Files are decoded with existing size/pixel limits. Exact decoded-image matches against current catalogue/album sources are flagged before import; unsupported/unreadable files appear as errors. This is image matching, not face recognition.

Approve individual entries, explicitly allow a flagged duplicate, Skip, or import all pending photos. Filenames become names, originals are copied into owned storage, and a cover/crop is generated. Each entry and created portrait commit together, so retrying an imported entry does not create it again. **Pause after current photo** stops between entries. Saved intakes and completed/error/pending states survive restart. **Scan for new / changed files** discovers additions; a file changed since the preview must be rescanned. Imported source files remain untouched.

Limits: at most 10,000 candidate images per scan, up to 32 MB and 8192×8192 pixels per chosen file. Scanning is explicit; there is no always-running filesystem watcher or background Windows service. Imported entries are an import journal; Undo/Trash controls the created portrait separately.

## Spreadsheet import and export

**Spreadsheet → Export catalogue CSV** exports stable IDs, names, categories, default folder links, notes, tags and custom fields. Choose a new `.csv` filename; existing files are never overwritten. Album photo files and named additional folder links are not replaced by CSV.

Open CSV or use **Paste CSV text**, map its headers and choose a default destination for new records. An existing record must match a known stable ID. Blank IDs receive new UUIDs; unknown/nonempty IDs are rejected rather than guessed by name. Unmapped properties remain unchanged on existing records. An explicitly mapped blank folder clears its default link, blank notes clear notes, and blank tags clear memberships. Category/tag IDs or existing names are accepted; unknown categories/tags must be created first. Tags accept a semicolon-separated list or a JSON string array. Export uses a JSON list so tag names containing semicolons/quotes round-trip correctly.

Preview names, destinations, folder links and tags, acknowledge the complete count, then Apply. All rows, tags and custom values commit atomically; errors roll back the batch and keep its preview available. Conflicting changed names are rejected for re-preview. The batch is undoable. New/updated image content is never supplied by the spreadsheet. CSV supports UTF-8/BOM, escaped quotes and multiline fields, with an 8 MB / 10,000-row limit. The preview displays the first 100 rows and states the total batch count.

## Visual colour search

Choose a target colour or **Use reference photo**, set tolerance, and optionally filter names, tags and minimum catalogue rating. Results rank by the dominant saved-thumbnail colour's RGB distance. **Index new / changed photos** computes small local colour summaries in batches; stop after the current batch and resume later. The cache persists and stale photo references are excluded until reindexed. No model download, face identification or network service is involved. This is dominant-colour matching, not semantic subject/clothing recognition.

## Storage and backup health

**Storage health** reports managed image count/bytes, database file size, backup archive bytes and missing image references. Refresh explicitly; it does not run a recurring disk scan. The cleanup preview includes only unreferenced UUID-named JPG/PNG files directly in app-owned media storage and at least 24 hours old. Portraits, albums, crops, backgrounds, settings, Trash and Undo references retain their media. Close image editors before cleanup. A review checkbox is required; native code rechecks candidates before removing anything. Original imports, linked folders, active photos, backup archives and arbitrary/traversal paths are not cleanup candidates.

Create a verified backup here or inspect an existing archive using **Verify backup**. Verification hashes the full archive contents and records its last successful check time locally; this is a historical verification time, not a promise that the file can never change afterwards. Backups include album media, reviews, project selections/notes, Smart Room rules, named links and durable intake state. Replace restores these; Merge imports them for added people, preserves current stable IDs and rewrites managed photo paths for the destination catalogue. Linked folder contents remain external references.

## Safety and verification

Schema 7 is additive. A schema-6 catalogue receives a readable `backup-v6-workflows-*.sqlite3` copy before migration. No production table is dropped/recreated. Accepted writes use the existing close-wait task tracking, domain validation, foreign keys, transactions and Undo journal; long image/disk work runs outside the UI thread. New rosters/candidate lists are paginated and the main canvas remains virtualized.

Tests use isolated debug catalogues. See the latest `BUILD_REPORT.md`, `evidence/power-upgrade-native.json`, `power-final-*.log`, `power-regression-*.log` and `power-*.png` for results and practical test limits. The desktop catalogue and linked source folders are not test fixtures.
