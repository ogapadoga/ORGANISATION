# Director’s Desk

Open **Director’s Desk** in the desktop portrait sidebar. Create a named board, or reopen an existing board. Boards are separate from the portrait roster and Studio project membership. The minimal laptop edition keeps its existing three-column workflow.

## Build a visual project

- Find portraits in the visual catalogue library. Click one to add it or drag it onto the canvas. The library initially renders 40 matches; search or Show more to reach other people. Multiple instances of a portrait can appear on different boards or the same board.
- Portrait items store the portrait ID rather than a copied name/photo. They resolve the current catalogue name and thumbnail. Double-click opens the existing profile; the arrow opens or links its folder through the existing native folder workflow. **Refresh catalogue** reads current shared changes. A deleted portrait leaves an unavailable reference rather than resurrecting the record.
- **Add reference image** uses the Windows picker and imports an app-owned JPG/PNG/WebP copy, respecting the existing 32 MB / 8192×8192 input limits. The copy is resized within 3840×2160 with its aspect ratio retained. The selected source file is never altered. Images display contained rather than stretched.
- **Add note** and **Add colour swatch** create independent board objects. Select one and choose **Edit selected** to change title, text, colour, position or dimensions. Apply changes explicitly or Cancel editing; navigation is blocked while these edits are pending. **Copy saved note** copies an active Keep-style Notes entry, including checklist marks, without changing the original. It is a snapshot rather than a live note link. Notes over the board’s 4,000-character limit are clearly disabled in the picker.
- Click an object to select it; Ctrl/Shift-click toggles additional objects. Drag on empty canvas to draw a selection rectangle. Drag a selected object to move the selection; the corner handle resizes the selected object.
- **Group selection** adds a named, coloured frame around selected non-group objects. Moving the group or editing its X/Y moves its member objects once. Individual members can still move independently. Nested groups are not supported. **Ungroup** removes the frame and retains its contents. Removing a group frame also leaves unselected members intact.
- **Connect items** lets you click the first and second item to add an arrow. Click the line or a connection in the left library to edit its label or review its removal. Removing an endpoint also removes dangling connections.

## Navigate and review

Hold **Space** and drag to pan with the hand cursor. Ctrl-scroll zooms around the pointer; ordinary scrolling pans the board. Zoom transforms one fixed layout and does not rearrange objects. **Fit on Screen** frames the complete composition; it is also available next to the cursor on right-click. Board coordinates are bounded to ±20,000 and item dimensions to 40–2,400 logical pixels.

**Present board** enters native fullscreen, hides editing chrome and frames the board. Space pan, zoom and Fit remain available; editing shortcuts are blocked. Escape or Exit presentation restores the previous fullscreen state. Board background and authored item colours remain the same in presentation/export, while surrounding controls follow the app’s Light/Dark theme. The Desk is a modal workspace so keyboard interaction does not operate the portrait roster behind it.

## Save, undo and remove

Successful gestures and applied edits save immediately in local SQLite. Each board keeps its own 20-step persistent Undo/Redo history; Ctrl+Z and Ctrl+Shift+Z work away from text inputs. History is separate from catalogue Undo. Another process changing a board causes stale revisions to be rejected rather than overwritten. Failed item edits stay in the inspector; failed geometry saves return to the last saved board and display the error. Accepted save/import/export tasks join the app’s close-wait handling. Leaving the Desk refreshes catalogue settings so existing automatic backup logic can observe the board changes.

**Remove selected**, Delete, connection removal and **Delete board** use the existing typed **Delete** check followed by a separate confirmation. Item removal is undoable within the board. Board deletion permanently removes that board/history after creating a verified full safety backup and rechecking its revision atomically. Catalogue portraits, imported original files and linked folders are not removed. Deleted boards can be recovered through the full safety backup; they do not enter portrait Recently Deleted.

There are at most 32 boards, 200 items and 400 connections per board, 16 MB of document/history JSON per board and 64 MB combined. Images are stored separately rather than inside JSON. A normal board renders at most 200 objects, and the portrait library is bounded separately from a 10,000-record catalogue.

## Export and backups

**Export PNG** renders the entire board at up to 4,000 pixels on its longest edge, regardless of current pan/zoom. **Export PDF** places the full composition, with its proportions preserved, on a rasterized A4 page at 2480×3508. Bundled fonts, labels, groups, notes, arrows, palettes and current shared portraits are included. Image sharpness is limited by the source reference/portrait thumbnail; export cannot recover detail absent from that image. Unavailable images receive placeholders and an explicit count after export. Exports require a new filename and never overwrite an existing file. Encoded output is limited to 50 MB.

Full backups retain board definitions, history and app-managed references used only by Undo/Redo. Replace restores these and rewrites media paths for the target data directory. Merge imports missing board IDs with remapped paths and preserves existing boards; portrait IDs remain stable. Portrait-only laptop arrangement import leaves Director’s Desk boards untouched. Unused-media reporting considers active and history-only board references, protecting them from cleanup. Detached owned files become candidates only under the existing reviewed storage-cleanup rules; no linked folder is scanned or modified.

## Implementation and verification

Typed documents use the existing settings table under `director_board:<UUID>`, with a private bounded history envelope and native revision/geometry/reference validation. No schema change or remote service is needed. The only added capability is read-only fullscreen-state inspection, used to restore the previous window state. Reference import reuses the bounded image pipeline and export reuses the existing safe new-file PNG/PDF writer.

See BUILD_REPORT.md, the native Director and regression reports under evidence/, and the frontend/Rust tests for current verification. Tests use isolated debug catalogues and blocked networking, never the live catalogue.
