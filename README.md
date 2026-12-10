# ORGANISATION-V3

This local project starts from the verified **ORGANISATION V2 0.3.32 release candidate**, source commit `db0d29ad05a084a21b8852be73d544b88c45bb15`. The source receipt is `C:\Codex\ORGANISATION-V2\artifacts\stabilization\db0d29ad05a0\candidate.json`. The portable executable and NSIS installer matched the receipt's SHA-256 hashes before the source export.

V3 carries forward the offline Windows catalogue, including the light grayscale interface, saved appearance and navigation, and portable backup and restore. It starts with the bundled demo catalogue. Ordinary V3 launches use the independent `com.local.organisation.v3` identity. The test launcher keeps its catalogue, app-managed media, backups and WebView data together under this checkout's `test-data`.

## Catalogue pages

Choose **New page** above the portrait grid and enter a name. Keep, edit or remove the suggested Blush, Powder and Cream columns, and add your own before choosing **Create page**. Use **Add colour column** above the grid to expand any page. Use a column’s **…** menu to delete it. If it contains portraits or has a saved Studio import inbox, choose another column on the same page. The portraits and the inbox destination move together. Each page keeps at least one column. Your existing portraits are on **Main catalogue**. Select a page by name to return to it. The catalogue remembers the selected page when you reopen the app. Workspace search and collections can include portraits from every page. Choose **Page settings** to rename the selected page. A page other than **Main catalogue** can be deleted once its columns hold no portraits or saved Studio import inboxes; Ctrl+Z restores it.

## Theme Pages

Theme Pages are a separate group in the page tabs. A Theme Page shows only the people who have certain tags; it never holds portraits. Choose **+ Theme Page**, name it, and set each tag to **Show people** or **Hide people**. Choose whether people need **any** or **all** of the shown tags, and pick a theme (by default the first shown tag's theme). The page updates as soon as anyone is tagged or untagged. People appear in their home page and column order with a label naming their home column, and the column buttons narrow the view. Cards open the normal profile and menu, but nothing can be moved, imported or deleted in bulk from a Theme Page. **Theme Page settings** edits or deletes the page. Deleting a page, or a tag it uses, never changes people; Ctrl+Z restores the page. Theme Pages are included in backups and in backup merges. The session opens on the catalogue page, not the last Theme Page.

## Build and launch

From this checkout, use Node.js 24, npm 11, Rust with the MSVC Windows build tools, and the Microsoft Edge WebView2 Runtime.

```powershell
npm ci
npm run build:portable -- -SkipLauncher
& '.\Launch ORGANISATION V3.cmd'
```

Run `npm run build:portable` to build a Windows release and refresh the Personal Launcher. Run `npm run build:desktop` to build and collect the Windows release and its NSIS installer. Both commands pass `--locked` to Cargo and export only after Tauri reports success. Use `-SkipLauncher` after npm's `--` for a disposable verification build. The test shortcut in this checkout opens an isolated profile.

If the Personal Launcher reports a pending update, close ORGANISATION V3 and run:

```powershell
pwsh -NoProfile -File "C:\personal-launcher\Publish-Release.ps1" -App "ORGANISATION V3" -Retry
```

Use the retry command printed by the build if the collector could not save a pending package.

On the owner's Windows PC, **Personal Launcher → ORGANISATION V3** runs `F:\Main Programs\ORGANISATIONV3\Current\organisation-v3.exe`. This deployment reads and writes its catalogue, thumbnails, managed backups and WebView profile in the sibling `Data\com.local.organisation.v3` directory. Keep `Current` and `Data` together. Release builds update `Current` on F: and keep previous program versions under `Previous`. The development checkout is `F:\Main Programs\ORGANISATIONV3\Source`. Its disposable profiles live under `Source\test-data`. The original LocalAppData catalogue is a migration recovery copy. Other ordinary installations outside this layout still use their own LocalAppData profile.

Double-click **ORGANISATION V3** in the project folder for the pink two-hearts launcher. The shortcut runs `Launch ORGANISATION V3.cmd` and opens the disposable profile at `test-data\smoke\com.local.organisation.v3`. The icon artwork is in `design/launcher-pink-hearts.png`.

The usual executable is `src-tauri\target\release\organisation-v3.exe`. When an open window locks that file, a portable build can be placed in `artifacts\portable\release\organisation-v3.exe`. The launcher chooses the newer of those two builds, preferring the usual executable on a tie.

To reopen a named disposable profile, pass its directory name from `test-data` as `-ProfileName`.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\launch-test.ps1 -ProfileName smoke
```

Use `npm run dev:desktop` for a fresh disposable native development profile. `npm run dev` starts the frontend at `127.0.0.1:1420`. The native desktop wrapper also accepts `ORGANISATION_V3_DEV_PORT` for a different port.

## Verify

```powershell
npm run check
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib
npm run test:native -- src-tauri/target/release/organisation-v3.exe
node .tools/verify-workflow-races.mjs src-tauri/target/release/organisation-v3.exe
```

Native checks create separate disposable profiles under `test-data` and write reports under `evidence/stabilization`. The catalogue suite verifies saved settings and normal process restart, and the native workflow suite exercises portable backup and restore. Development details are in [the verification guide](scripts/README-V3.md).

`pwsh -NoProfile -File scripts/build-candidate.ps1` packages a clean-commit candidate, verifies its recorded inputs, and exports its executable and installer. Installer execution is an explicit Windows integration step.

## Workflows

- **Catalogue:** All columns on the selected page or one focused column; names/notes search; Add portrait; Import images. Click a portrait to open its profile; double-click or use its folder action to open a linked folder. Ctrl-click and the selection controls support batches.
- **Catalogue toolbar:** visible Undo/Redo and exclusive Photo, Names and Folders modes. The Tools disclosure contains selection, advanced filters, saved views, comparison, history, Trash, bulk editing and contact sheets. The separated section removal action keeps its existing confirmation flow. Each column's `…` menu contains Photos per row and Auto.
- **Restore a column** in Catalogue settings. Choose a vacant slot, set its name and colour, then save. The column returns empty in its original position.
- **Image import** accepts JPEG, PNG, WebP, HEIC/HEIF, AVIF, JPEG XL and common camera RAW files (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2 and others) in the catalogue picker, catalogue drops and Studio import inbox. Drop several images on a desktop portrait to add them to its album. HEIC, AVIF, JPEG XL and RAW are read with the image codecs installed in Windows, such as the HEIF, AV1, JPEG XL and Raw Image Extensions; without the matching codec the app reports that the photo cannot be read. Photos are limited to 32 MB. Camera RAW files chosen with **Import** can be up to 128 MB, while dropped files stay limited to 32 MB. Very large HEIC, AVIF, JPEG XL and RAW images are scaled to 8192 pixels on the long side while decoding.
- **Drag photos out:** hold **Alt** and drag a catalogue portrait, or a selection, into Explorer, a chat or an editor. In a portrait profile, drag the large photo. The drop receives a copy named after the person, such as `Anna Novak.jpg`; the app's own files are never moved or renamed. Copies are staged in `%TEMP%\ORGANISATION V3 drag` and removed after an hour.
- **Used in** on a portrait profile opens its collections, Studio project member details, and matching Smart Rooms.
- **Temporary catalogue order** is under Tools → Sort catalogue columns. Name, Recently added, Last edited and Highest rated apply within each column. Choose **My arrangement** to resume hand placement. Restarting also returns to your arrangement.
- **Workspace search** opens from Quick search on the rail or `Ctrl+K`. Choose **Search everywhere** to find matching names and saved text across portraits, collections, Studio projects and members, Smart Rooms, Boards and Notes. Use the arrow keys and Enter to open a result.
- **Collections:** shared portrait memberships and independently saved visual themes. Room view offers the doorway gallery. A collection does not duplicate the people in the catalogue.
- **Collection folders** group collections in the Collections hub. Use **New folder**, then create a collection there or use **Edit → Collection folder** on an existing one. Browse **All collections**, **Unfiled** or a named folder. **Manage folder** lets you rename or remove it. Removing a folder returns its collections to Unfiled.
- **Smart Rooms** in Studio can exclude collections and combine ranges on number and date custom fields. Enter **From**, **To**, or both. Bounds are inclusive. A portrait needs a saved value for each active range, and membership in any excluded collection removes it from the results.
- **Catalogue selection → Studio project** offers **Add to existing project** and **Create project from selection**. The project opens after saving. New members follow the selection’s catalogue order. Existing positions, decisions, ratings and notes are preserved.
- **Backups & recovery → Second backup copy** links a folder on another drive to this profile. New manual, automatic and safety backups are verified locally and copied there. The app retries pending copies every 30 seconds while open, including after a restart. Local and destination verification times are shown separately. Pending automatic backups are kept locally until copied. Changing folders copies the tracked local archives to the new folder. Turning the feature off cancels pending copies; existing archives remain on the drive.
- **Backups & recovery → Preview / Restore → Restore one portrait…** compares a saved portrait with its current record. Choose the cover and crop, entire album, portrait notes, or a combination. A safety backup is saved before applying your choices. If the portrait is in Recently Deleted, recover it there first.
- **Studio → Storage health → Missing image references** lists the affected covers and album entries. Restore a missing source with **Locate replacement…**, then use **Rebuild thumbnail** to apply the saved crop. Items that share a missing file recover together.
- **Link folders by name** in **Tools → Folder links** asks for the folder that holds one subfolder per person and links each portrait to the subfolder with the same name, ignoring capital letters and extra spaces. A preview lists every match; portraits that already have a different folder are left unticked, and names that match more than one folder or portrait are skipped, as are folders whose names contain characters Windows cannot pass on safely (rename them and choose the parent again). Confirming links the ticked portraits in one step that a single Undo reverses. Folders and files are never moved or changed.
- **Duplicate finder** groups identical image bytes and shared folder links. With **Also find visually similar images** it also compares two perceptual hashes of each photo: a DCT hash of its light pattern and a gradient hash. Photos are grouped only when both agree, so resized, recompressed, lightly cropped or brightened copies match while different photos with a similar layout stay apart. Mirrored photos are not matched.
- **Review merge** in the duplicate finder lets you choose the portrait name, cover, default folder and conflicting custom fields. The preview shows the result, additional folders remain usable, and one Undo restores the group.
- **Board references** in a Studio project attach existing Board items. Open the original item or its linked folder from the project. Detach removes the reference from that project only.
- **Project rounds** in Studio save the full ordered roster with each member’s name, project rating, decision and project note. Open a saved round on its own or compare it with another round or the current roster.
- **Export project handout** in Studio saves a PDF contact sheet or CSV from the whole roster or only its picks, in project order. Choose photos (PDF), names, roster positions, project ratings, decisions and project notes. The initial selection shares names and, in PDF, photos. Long PDF captions continue in subsequent cells. A single PDF supports up to 100 pages and 50 MB of page images. CSV supports up to 8 MB and quotes formula-like text as a literal for spreadsheets.
- **Boards and Studio:** Boards retain folder/cover workflows. Studio contains projects and candidate decisions, smart rooms, explicit image inbox scans, CSV exchange, colour indexing and storage inspection.
- **Studio spreadsheet exchange:** Catalogue CSVs use stable column IDs so pages can share column names. Older CSVs with unique names still import. When names repeat, an existing portrait can keep its current column. Use a column ID to move it or add a new portrait to a specific column. Formula-like text is exported as a literal. Keep the optional `organisation_literal_text_v1` column when reimporting to preserve leading apostrophes exactly.
- **Notes:** local notes and checklists with draft recovery. Existing archived data from earlier app versions remains compatible with backup and restore.
- **Backups & recovery:** create, verify, export, inspect, merge and replace portable backups; automatic schedules and durable replacement recovery remain available.
- **Appearance and Settings:** page column colours, bundled fonts, display overlays, local preferences and light/dark interface. The rail can be resized or collapsed; catalogue zoom, pan, Fit on Screen and Zen are available.

Deleting a card does not delete its linked folder. Image imports make app-owned copies. Keep original files in your own folders.

## Visual search (prototype)

**Tools → Visual search** finds portraits from a written description, such as "black and white photo", and finds portraits that look like a chosen one. Choose **Index photos** first. Indexing reads each app-managed thumbnail once. Then use **Search**, **Similar** on a result, or **Find similar to selected** with one portrait selected. Results can be selected or compared.

The prototype runs Apple's MobileCLIP2-S2 on the CPU through Hugging Face candle. Libraries that only have MobileCLIP-S1 keep using it. The panel names the model in use. It works offline and never changes catalogue records. Each model keeps its own embeddings in `performance-cache/semantic-<model folder>.bin`, such as `semantic-mobileclip2-s2.bin`, keyed by thumbnail contents. After installing a new model, choose **Index photos** once. The caches are left out of backups and rebuild when deleted or damaged.

The models are not bundled. Put `open_clip_model.safetensors` (398 MB), `open_clip_config.json` and `tokenizer.json` from [timm/MobileCLIP2-S2-OpenCLIP](https://huggingface.co/timm/MobileCLIP2-S2-OpenCLIP) in the library's `models\mobileclip2-s2` folder. On the owner's PC that is `Data\com.local.organisation.v3\models\mobileclip2-s2`. The config file tells the app to use the MCi2 image encoder. MobileCLIP-S1 from [apple/MobileCLIP-S1-OpenCLIP](https://huggingface.co/apple/MobileCLIP-S1-OpenCLIP) still works in `models\mobileclip-s1`. Both models use Apple's Machine Learning Research Model licence, which allows non-commercial research use only; each folder keeps its `LICENSE` file. `ORGANISATION_V3_SEMANTIC_MODEL` points the app or the Rust tests at another folder. With it set, `cargo test` also runs the real-model check. The checkout's git-ignored `models\` folder holds development copies.

**Manage collections** for one portrait suggests collections from its indexed look-alikes. When at least two of its 12 closest look-alikes belong to a collection, that collection appears as a chip; click it to tick the collection, then choose **Apply**. Only close look-alikes count, suggestions never change membership by themselves, and without a visual search index none are shown.

candle 0.11.1 gives wrong results for every image after the first in a stacked MobileCLIP batch. The code therefore embeds one image per thread, and a test checks that.

### Faces

New crops start around the face. When the crop editor opens a new photo it centres the main face across the frame, a little above the middle, and zooms in only when the face would look small; adjust it as usual. Studio inbox imports crop their 620 x 800 thumbnail around the face the same way. Saved crops and batch imports are unchanged. Faces are found by [YuNet](https://huggingface.co/opencv/face_detection_yunet) (OpenCV Zoo, MIT licence), which is built into the app; without a face the crop stays centred.

**Index photos** in Visual search also looks for a face in each portrait photo when the [SFace](https://huggingface.co/opencv/face_recognition_sface) recognition model is installed. Put `face_recognition_sface_2021dec.onnx` (39 MB, Apache-2.0) in the library's `models\sface` folder; on the owner's PC that is `Data\com.local.organisation.v3\models\sface`. Then:

- **Find this person** with one portrait selected lists portraits whose faces probably show the same person (SFace's published similarity threshold, 0.363), most alike first.
- The duplicate finder's **Also find possibly the same person** groups portraits with a stricter similarity of 0.55, to catch someone entered twice. Review each group; nothing is merged automatically.

Face descriptions are kept in `performance-cache/faces-sface.bin`, keyed by thumbnail contents, left out of backups and rebuilt when deleted. Both face models run on the CPU through [tract](https://github.com/sonos/tract). `ORGANISATION_V3_FACE_MODEL` points the app or the Rust tests at another SFace folder; with `ORGANISATION_V3_FACE_FIXTURES` pointing at a folder holding OpenCV Zoo's SFace `example_outputs/demo.jpg` saved as `sface_demo.jpg`, `cargo test` also checks real faces against OpenCV's reference result.

## V2 release history

Version **0.3.31** introduces a light grayscale interface: white and soft-gray surfaces, charcoal controls, restrained borders, and a light Image Viewer. Photos, PSD previews, saved catalogue colours, note colours and collection artwork retain their colours. Fullscreen image viewing stays black.

Version **0.3.30** applies the requested **League Spartan + Manrope** pairing: bold display headings and readable body/control text, with bundled offline fonts and selectable Appearance preferences.

Version **0.3.29** prevents stale spreadsheet previews from overwriting newer metadata, keeps Apply batches stable, resolves failed folder opens against fresh records, and ignores obsolete read errors. The second reliability pass and its verification limits are recorded in [the pass-two audit](docs/WORKFLOW-AUDIT-PASS2-2026-11-06.md).

Version **0.3.28** fixes workflow races around folder relinking, Board refreshes, tag creation, and save acknowledgements. Completed saves retry their refresh without repeating the write, and overlapping folder/Studio actions receive feedback. The audit, regression evidence, native verification and remaining limits are documented in [the workflow audit](docs/WORKFLOW-AUDIT-2026-11-06.md).

Version **0.3.3** sets the catalogue's minimum zoom to **44**, matching the supplied reference view's saved zoom. Ctrl+wheel, scrub zoom, Reset view and restored settings respect this minimum; zooming in remains available. Older backups with smaller saved values remain importable and display at the new minimum.

Version **0.3.2** simplifies the portrait context menu to **Link Folder**, **Delete** and **Tags**. These act on the portrait that was clicked; deletion keeps its existing confirmation and recovery behavior.

Version **0.3.1** adds confirmed picture deletion to the Image Viewer: select a picture and press Delete or use the Delete button to move it to Windows Recycle Bin. It works in the browser and fullscreen, advances to the next image and preserves search/filter/sort. V1 files and application-managed media are protected. See [the viewer guide](docs/IMAGE-VIEWER.md).

Version **0.3.0** adds a dark folder image viewer for Windows Explorer and V2, grouped file thumbnails, black fullscreen viewing, navigation, zoom and pan. Open **Image Viewer** in the sidebar. Portable Explorer setup and controls are documented in [docs/IMAGE-VIEWER.md](docs/IMAGE-VIEWER.md).

A local Windows visual archive for portraits, linked folders, themed collections and project work. V2 keeps the existing offline Tauri / React / Rust / SQLite workflows and gives them a light, minimal grayscale interface with persistent navigation, grouped tools, clear search, and prominent Add and Import actions.

Version **0.2.1** adds parallel batch image import, Pause/Resume/Stop, stable-ID retries, a shared native image executor, and a persistent content-keyed inbox fingerprint cache. Automatic concurrency uses the available logical processors, capped at 24; this machine uses 24. Foreground image jobs take queue priority. Image jobs share an estimated 4 GiB working-memory admission budget; existing per-image size and decoder allocation limits remain in force. Native SQLite commits remain serialized in source order.

Import batches are bounded to 24 files and at most 32 MiB of raw dropped-image bytes. Native picker paths avoid transferring the image bytes through JavaScript. Stopping finishes/drains accepted preparation, retains committed portraits and permits remaining-only retry. Closing while paused cancels and drains the import before the existing close barrier exits. Successful imports preserve the original files.

Inbox fingerprints are cached under the library's `performance-cache/fingerprints.json`. The cache is derived and rebuildable, keyed by the encoded file's SHA-256 plus an algorithm version; encoded contents are still read and checked on a cache hit. It avoids repeated pixel decoding without trusting modification timestamps. Backups do not need this derived cache. During inbox commit, the app rechecks source references and duplicate-entry constraints.

Advanced local tuning can set `ORGANISATION_V2_CPU_WORKERS` to an integer from 1 through 24 for that app process; invalid/unset values use automatic selection. Twelve workers offers a lower-concurrency alternative. No CPU affinity, Windows power-plan, process-priority or clock settings are changed. Performance measurements, scope and remaining work are recorded in `docs/CPU-PERFORMANCE.md` and `evidence/cpu/`.

## Historical V2 documentation

The [V2 verification notes](docs/V2-VERIFICATION.md), [V2 plan](docs/V2-PLAN.md), [V2 development guide](scripts/README-V2.md) and [V1 references](docs/v1-reference) document the earlier checkouts.
