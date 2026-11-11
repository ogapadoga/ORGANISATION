# Data Model

## Director’s Desk (30 October 2026)

The existing settings table stores one validated `director_board:<UUID>` JSON envelope per board, without a schema change. Each envelope has a typed document, optimistic revision and up to 20 Undo/Redo document snapshots. Documents contain a name/background, up to 200 typed items (portrait ID, owned reference image, note, swatch, group) and 400 endpoint-validated connections. Group membership excludes nested groups. Finite position/dimension and text/colour/ID checks run natively. Limits are 32 boards, 16 MB per envelope and 64 MB combined.

Portrait instances store stable IDs and resolve shared names/photos rather than copying their metadata. Reference images use an explicitly owned `source_path`; recovery/media traversal includes current and historical board documents for backup path rewriting, archive collection and unused-media retention. Replace restores the envelopes and media; Merge adds missing board IDs and remaps paths while preserving existing board IDs/history. Portrait-arrangement transfer leaves boards untouched. Save and history travel use transactions/revision checks. Board deletion creates a verified full safety copy then conditionally deletes only the reviewed revision; it does not enter portrait Undo/Trash. No linked folder or source file is owned by the board.

## Keep-style notes (29 October 2026)

Validated note JSON uses the existing settings table under `keep_note:<UUID>` keys; no schema change. Fields include title/body, checklist items, labels, colour, pin/state, position and optimistic revision/update time. A narrow native command validates IDs, limits, state and revisions. Notes are separate from Feedback and portrait metadata. Full backup copies/restores these rows; Merge adds only missing note IDs and validates the combined collection. Portrait-arrangement transfer intentionally leaves desktop notes untouched. Limits are 2,000 notes, 20,000 body characters, 200 checklist items, 20 labels, 512 KB per note and 32 MB combined. Recovery drafts live in the app webview's local storage until acknowledged; note save remains SQLite-backed. Notes do not enter the portrait Undo journal; Trash retains them until explicit removal.

## Studio workflows — schema version 7 (27 October 2026)

`007_power_workflows.sql` adds tables without rewriting existing portrait rows. A version-6 catalogue first receives a SQLite `backup-v6-workflows-*.sqlite3` safety copy. This supersedes the earlier statement that schema 6 is the current version; the existing browsing preferences remain in the same settings table.

- `portrait_photos`: photo UUID, cascading portrait reference, label, owned original/thumbnail paths, independent transform JSON and position. A selectable cover still uses the existing `portraits.thumbnail_path` / `portrait_crops` representation for compatibility.
- `portrait_links`: UUID, cascading portrait reference, label and external folder path. The existing portrait link remains the default.
- `portrait_reviews`: one cascading portrait row, rating constrained to 0–5 and decision constrained to undecided/pick/reject.
- `projects`: UUID, name and project notes. `project_people` has a composite project/portrait key with cascading references, persistent position and independent rating/decision/notes.
- `smart_rooms`: UUID, name, validated rule JSON and hex colour. Rules store optional project/tag IDs, query, rating, decision and folder status, and evaluate against current shared data.
- `intake_batches`: UUID, selected root, destination category and timestamp. `intake_entries` records path, decoded-image fingerprint, pending/imported/skipped/error status, error and optional created portrait. Batch/path/fingerprint is unique; entry import and portrait creation commit together.
- `image_colours`: derived portrait/thumbnail reference and colour cache. Changed thumbnail paths invalidate the cached result. Portable backup path rewriting includes the cache without retaining stale cache-only media.

The first six domain tables join the existing Undo journal. Portrait Trash payloads include album/link/review/project-member rows and missing project definitions. Import queue and colour indexing metadata do not flood Undo. Four earlier browsing preferences and historical successful managed-backup verification timestamps remain settings; verification keys are written only by the native verifier. Full backup/replace preserves all tables; Merge imports workflow rows associated with newly added portraits and maps media/tag/category references. No linked external contents are copied or cleaned.

## Browsing preferences — existing settings table (26 October 2026)

These keys extend the existing generic settings table; the schema remains version 6 and no migration or portrait-row rewrite is needed. The native settings boundary rejects invalid batches atomically.

| Key | Stored value | Default / behavior |
| --- | --- | --- |
| `navigator_visible` | Boolean | Visible when absent; applies to the main portrait canvas |
| `navigator_width` | Integer 180–360 | 240 px when absent/invalid |
| `sidebar_collapsed` | Boolean | Expanded when absent |
| `sidebar_width` | Integer 180–420 | Original responsive width: 208 px at window widths ≤1400, otherwise 236 px |

Collapsed presentation uses a 56 px rail without discarding the saved expanded width. Portrait review stores only a transient ordered list of IDs, current index and return-view state in React. It reads existing `portrait_crops.source_path` or `portraits.thumbnail_path` through the validated native source resolver and writes no new photo, crop, tag, link or database record.

## Catalogue tools — schema version 6 (20 October 2026)

Migration `006_catalogue_tools.sql` adds the following tables without rewriting the existing catalogue. A version-5 catalogue first receives a SQLite `backup-v5-tools-*.sqlite3` safety copy.

- `history_batches`: stable operation UUID, sequence, label, applied flag and creation time. `history_rows` stores old/new JSON rows linked to each batch by a cascading foreign key. Connection-local TEMP triggers record whitelisted domain tables only while a labelled operation is active. Undo/Redo replays a complete batch in a deferred-foreign-key transaction; starting a new branch removes the undone branch atomically. Retention is 100 operations / 30 days.
- `portrait_trash`: portrait ID, name, original section, thumbnail reference, complete recovery JSON, deletion time and 30-day expiry. JSON includes the portrait, crop/source, memberships and parent tag definitions, custom values/definitions and shortlist membership. Restore validates the destination and preserves current parent definitions. Expired rows are pruned on catalogue open.
- `custom_fields`: stable ID, case-insensitive unique name, immutable text/number/date kind and order. `portrait_fields` has a composite portrait/field key and cascading foreign keys. Values are validated at the native boundary.
- `portrait_shortlist`: portrait foreign key and persistent order; up to 1,000 entries.
- `saved_views`: stable ID, name, view/filter kind, bounded JSON state and update time. JSON records roster or collection state and is validated again before frontend application.

The snapshot includes `workspace` with history summaries, recovery summaries, field definitions/values, shortlist and saved views. Full journal row payloads are not sent to the webview on every snapshot.

The deletion semantics below are extended: portrait deletion archives recovery data in the same transaction before removing the active row. Managed media remains while referenced by an active record, Trash or Undo/Redo. Permanent purge requires review and clears history; only unreferenced UUID-named JPG/PNG files in owned thumbnail storage can be cleaned. Linked folders and original import files are never cleanup targets.

Full backup/replace includes schema-6 metadata and recovery-only media, with nested managed paths rewritten for portability. Room background images referenced by active themes/presets or history are included. Merge preserves current stable portrait IDs and maps compatible field/tag/section definitions for imported records. See `CATALOGUE_TOOLS.md` for user workflows and limits.

## Portrait crop editor (migration 003)

`portrait_crops` stores one optional row per portrait: `portrait_id` (primary key and cascading foreign key), `source_path` (app-owned full-resolution, orientation-normalized lossless PNG), and `transform_json` (zoom, normalized horizontal/vertical position, quarter-turn rotation, horizontal/vertical flips, Fit/Fill, and crop-frame size). Existing portraits, sections, settings and Boards rows are not rewritten by this additive transaction. A v2 catalogue receives a SQLite backup named `catalogue.backup-v2-crop-<uuid>.sqlite3` before migrating; upgrades from v1 retain the existing v1 backup.

Imports create UUID-named draft source and working-preview files in managed thumbnail storage, held by a native session token. Cancel/replacement releases them. Done writes new permanent source/output files before committing the thumbnail reference and transform together. Failed database writes remove only those new outputs and keep the draft retryable. Add/Edit Portrait commits the crop and form in one transaction only when the parent form is saved. Replacing/deleting a portrait cleans up its previous managed source and thumbnail after the database change succeeds.

The shared `src/config/portrait-frame.json` defines 31:40 throughout the editor and portrait grid, and a 620×800 lossless PNG output. Boards keeps its independent landscape ratio. Legacy JPEG thumbnails have no retained original; the existing image is the initial editing source until a new photo is imported.

## Boards extension (migration 002)

`board_items` is a separate category table. It stores `id`, original `display_name`, short `display_title`, `thumbnail_path` (app-owned cover), `linked_folder_path`, `notes`, `sort_order`, cached folder status, last-opened time and created/updated timestamps. Membership in Boards is represented by this table; it is not a fourth portrait section. Indices support manual order and update timestamps. Category name and preferred sort are optional existing-settings keys `boards_name` and `boards_sort`; defaults are resolved in the UI without inserting example items or rewriting existing settings. A transactional migration with a v1 SQLite backup leaves portrait records and the three configured sections unchanged.

SQLite is the persistent source of truth.

See `starter/001_initial.sql`.

## `sections`

- `id` TEXT primary key
- `name` TEXT
- `color` TEXT hex colour
- `position` INTEGER
- `is_visible` INTEGER boolean
- `created_at` TEXT
- `updated_at` TEXT

Seed exactly three default sections:
- blush / `#FAE0EE`
- powder / `#E3EBF1`
- cream / `#F5EEDB`

## `portraits`

- `id` TEXT primary key
- `section_id` TEXT foreign key
- `display_name` TEXT not null
- `thumbnail_path` TEXT nullable; app-owned thumbnail path
- `linked_folder_path` TEXT nullable; user folder
- `notes` TEXT not null default empty
- `sort_order` INTEGER
- `last_folder_status` TEXT nullable
- `last_opened_at` TEXT nullable
- `created_at` TEXT
- `updated_at` TEXT

`last_folder_status` is a cache/UX hint, not absolute truth. Revalidate when the user attempts to open or explicitly refreshes status.

## `settings`

- `key` TEXT primary key
- `value_json` TEXT not null
- `updated_at` TEXT

Initial keys:
- `portrait_size`
- `show_folder_action`
- `last_view_mode`
- `last_focused_section_id`

Optional appearance keys (stored in the existing settings table; no schema migration):
- `appearance_heading_font`: `playfair` (default), `tenez`, `bodoni`, `georgia`.
- `appearance_body_font`: `inter` (default), `segoe`.
- `thumbnail_overlay_enabled`: boolean; default true.
- `thumbnail_overlay_colour`: six-digit `#RRGGBB`; default `#FAD7CE`.
- `thumbnail_overlay_strength`: integer 0–100; default 22.
- `thumbnail_corner_radius`: integer 0–32 pixels; default 12.
- `thumbnail_shadow`: integer 0–30 percent; default 8.

Missing/invalid loaded appearance values fall back safely without rewriting stored values. Native save validation rejects invalid preferences. Category colours continue to live only in `sections.color`, addressed by stable ID. Display effects never alter image/crop records or image files.

## Momentum Pan preferences

Momentum Pan preferences use the existing settings table with no migration:
- `momentum_enabled`: boolean, default true.
- `momentum_speed`: integer 25–300 percent, default 100.
- `momentum_deceleration`: integer 10–100, default 50; higher means faster slowdown.
- `momentum_max_speed`: integer 25–300 percent of the original speed limit, default 100.

Missing or malformed loaded values fall back to defaults without rewriting the database. The native settings command rejects invalid values atomically. Updates use the existing coalesced settings writer and close-time flush. These preferences affect canvas motion only; portrait records, image crops, files and folder links are unchanged.

## Indices

At minimum:
- portraits(section_id, sort_order)
- portraits(display_name COLLATE NOCASE)
- sections(position)

## Deletion semantics

Deleting a portrait:
- remove the database record;
- remove only its app-owned cached thumbnail if safe;
- never touch `linked_folder_path`.

Deleting a section:
- Added by user request on 6 October 2026. Confirmed deletion removes its tab, column and section row; at least one category must remain.
- Portraits must be moved to another existing category first, retaining their IDs, photos/crops, tags, names, notes and folder links. They append in their existing order.
- Move, delete and clearing focus on the removed category commit together. A changed portrait count rejects a stale confirmation without changes.
- Default sections are seeded only on initial database creation, so deleted categories are not restored on restart. No schema migration is required.
- Rename/colour settings validate the complete current set of one to three categories.
- Backup merge retains matching category IDs; a missing source category maps to the first remaining destination category. Replace restores the backup's categories exactly.

## Tags — schema version 4

Migration `004_tags.sql` adds three tables without changing existing portrait, section, Board, crop or settings rows. A version-3 catalogue is backed up with SQLite's backup API before migration. Existing earlier upgrade backup paths remain supported.

- `tags`: stable UUID primary key; unique trimmed case-insensitive name key; stable slug; description; theme ID; validated JSON overrides; pinned flag; order; creation/modification timestamps. Renaming never changes identity.
- `portrait_tags`: composite `(portrait_id, tag_id)` key with cascading foreign keys, plus per-collection `sort_order`. This junction is the sole membership source. No portraits or image files are copied for collections.
- `tag_theme_presets`: immutable UUID presets with a name, built-in base theme ID, validated resolved overrides and creation timestamp. Copying creates independent configuration.

Snapshots project `tagIds` onto each portrait using one indexed membership query. `Snapshot.tags` includes tag definitions, memberships/order and custom presets. Portrait input has optional `tagIds`: omission preserves memberships; an explicit array replaces only the membership differences in the same transaction as portrait edits. Unchanged memberships retain manual collection order.

Bulk add/remove/replace validates every referenced person/tag before writing and commits atomically. Merge unions membership into the destination, retains its theme, and deletes only the source tag. Tag deletion cascades junction rows, never portrait rows. Collection reordering updates only the junction; Hub ordering updates only tags.

New settings: `tag_chip_visibility` (`hide`, `first`, `three`, `all`), `tags_hub_sort` (`manual`, `name`, `count`, `updated`), and `tag_view_preferences` (UUID-keyed map of optional `size` 72–240 and validated `sort`). Original-column indicators are stored as per-tag `showSource` theme overrides. All use the existing settings queue and close-time flush.

Theme JSON is a closed whitelist of local font IDs, six-digit colours, enumerated treatments, booleans and bounded numeric values. It cannot contain remote asset URLs, executable CSS, scripts, or arbitrary filesystem paths.

## Feedback — schema version 5

Migration `005_feedback.sql` adds `feedback_notes`. A version-4 catalogue receives a SQLite safety copy before migration; original portrait, section, tag, Board, crop and settings rows are preserved.

Each note has a stable UUID, title (1–200 characters), body (up to 100,000 characters), category (`ideas`, `problems`, `design`, `workflow`, `next-release`), priority (0–3), status (`open`, `considering`, `planned`, `in-progress`, `done`), archive flag, manual order, revision and UTC timestamps. Category/archive moves append to the destination. Manual reorder is transactional within a category and archive view. Updates and deletion require the current revision to protect against stale editors.

Feedback is loaded separately from the portrait snapshot. Its serial autosave queue retains edits during an in-flight write, exposes failures, and flushes before navigation and native window close. Notes stay local; no external submission occurs.

Backup manifests include `feedback_count` (default zero for older archives). Replace restores all Feedback fields; merge appends absent stable IDs while preserving existing notes. Older extracted database copies migrate before restore. The original archive is never rewritten.
