# UI study and Codex handover (2026-11-16)

Claude Code studied ORGANISATION-V3 at commit `000eefd`. The study ran the release build in a disposable `test-data` profile with the bundled demo catalogue, screenshotted every screen in light and dark at 1520×940, 1180×720 and 1000×700, and reviewed the frontend and Rust code. Screenshots are in `evidence/ui-study-2026-11-16/`, which is git-ignored and exists only on this computer.

The prompts in section 4 are meant for Codex, in order, one per task. Each one ends with a commit.

## 1. Ground rules for every prompt

- Follow `AGENTS.md`, in particular **Shared tooling (Claude Code + Codex)**. That means one agent at a time, starting with `git status`, staging files by name, an `Agent: Codex` trailer, and no destructive git commands.
- **Design authority:** the user asked for a major UI improvement on 2026-11-16. The visual design may change, but **V2 workflows, persistence, IPC, transactions, close barriers, backup and recovery behaviour stay exactly as they are.** Do not change Rust behaviour or the database schema in these UI tasks.
- **Verification for every task:**
  - Run `npm run verify`.
  - Build with `npm run build:portable`.
  - Run `npm run test:native -- src-tauri/target/release/organisation-v3.exe`.
  - Run `node .tools/verify-workflow-races.mjs src-tauri/target/release/organisation-v3.exe`.
  - Capture before/after screenshots with `node scripts/ui-capture.mjs src-tauri/target/release/organisation-v3.exe`. It writes light and dark screenshots of every rail page at two window sizes to `evidence/stabilization/ui-capture-*`.
  - Look at the screenshots yourself before you finish.
- **Native harness selectors:** `scripts/verify-v3.mjs` and `.tools/verify-workflow-races.mjs` find elements by accessible names. Examples:
  - the `Portrait catalogue.` heading
  - the `Main navigation` complementary region
  - `Add portrait`, `Save portrait`, `Reset view`, `ALL`, `+ Create backup`, `Open backup…`, `Room view`, `New item`, `+ New project`
  - the `Dark mode` switch, and `Expand sidebar` / `Collapse sidebar`

  If a task renames one of these, update the harness in the same commit and say so in the commit body. Never weaken an assertion to make it pass.

- Every new behaviour needs a Vitest test (Testing Library and jsdom are already set up).
- Report each check as PASS, FAIL or SKIPPED in the commit body and in your handoff note.

## 2. Verified bugs

Each of these was reproduced in the running release build.

| #   | Bug                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Where                                                         | Evidence                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| B1  | **Dark mode is unreadable.** The `[data-ui-theme="dark"]` block re-declares the _light_ `--v2-*` values, so the shell, rail and catalogue stay `#fafafa`/`#f5f5f5`. Meanwhile `dark-theme.css` switches text to `#e6e6e6`. Measured: the `h1` is rgb(230,230,230) on rgb(250,250,250), and the active rail item is rgb(223,223,223) on rgb(232,232,232). The Boards title, empty states and primary buttons are invisible.                          | `src/styles/v2.css:506-518`, `src/styles/dark-theme.css`      | `31-dark-catalogue-1180.png`, `33-dark-boards.png`, `34-dark-room.png`, `37-dark-after-3s.png` |
| B2  | **"Edit & tools" never closes.** It is a bare `<details>`. Escape, an outside click, or choosing an item (it stays open behind the Settings dialog) all leave it open.                                                                                                                                                                                                                                                                              | `src/components/Toolbar.tsx:206`                              | `13-settings.png`, `14-context-menu.png`                                                       |
| B3  | **Dialogs put focus on the "×" button instead of the intended field.** `Modal` calls `showModal()` in an effect _after_ React's `autoFocus` has run. So Ctrl+K followed by typing does nothing, and Add portrait does not focus Name. This affects every `Modal` child that uses `autoFocus`: CommandPalette, PortraitDialog, DeleteDialog, DeleteCategoryDialog, ProtectedDeleteModal, ProfileExtras, PeoplePicker, TagOperations and TagSettings. | `src/components/Modal.tsx:20-33`                              | `12b-command-palette-query.png` (typed text missing)                                           |
| B4  | **Command palette matches the type prefix.** The filter runs on `"Portrait · Name"`, so the query `port` returns 40 portraits when only 2 names contain "port". There is no ranking, and the active row uses an inline hard-coded outline colour.                                                                                                                                                                                                   | `src/features/power/CommandPalette.tsx:73-79,118`             | —                                                                                              |
| B5  | **Notes and Director's Desk overlays:** Escape does not close them, and the hidden rail and catalogue stay focusable with Tab and visible to screen readers (not `inert`).                                                                                                                                                                                                                                                                          | `src/App.tsx:1353-1373`, `NotesBoard.tsx`, `DirectorDesk.tsx` | `20b-after-notes-escape.png`                                                                   |
| B6  | **The rail does not fit the minimum window (1180×720).** The nav scrollHeight is 527 in a 438 client area, so Appearance and Settings sit behind a scrollbar (which has a dark track even in light mode).                                                                                                                                                                                                                                           | `src/styles/v2.css` (rail)                                    | `30-catalogue-1180.png`                                                                        |
| B7  | The brand badge says **"V2"** in V3.                                                                                                                                                                                                                                                                                                                                                                                                                | `src/components/ArchiveRail.tsx:71`                           | all screenshots                                                                                |
| B8  | **Settings opens without flushing in two places.** The rail path flushes pending settings writes before opening Settings (`App.tsx:572-576`). The Toolbar menu (`App.tsx:673`) and the section menu "Section settings" (`App.tsx:1098`) open it without flushing, so they can race a pending write.                                                                                                                                                 | `src/App.tsx`                                                 | code                                                                                           |
| B9  | Boards search placeholder says "Search your notes, projects, ideas…".                                                                                                                                                                                                                                                                                                                                                                               | `src/features/boards/BoardsPage.tsx`                          | `03-boards.png`                                                                                |
| B10 | **Toasts:** errors disappear after 6.5 s like any other notice. The toast is a clickable `<div>` with no close button or keyboard access. 106 call sites show raw `String(e)` text.                                                                                                                                                                                                                                                                 | `src/state/useCatalogue.ts:84-87`, `src/App.tsx:1434-1442`    | code                                                                                           |
| B11 | The collapsed rail width disagrees between two variables: `--archive-rail-width` is 64px while `--sidebar-width` is 56px. There are also stray `{" "}` text nodes.                                                                                                                                                                                                                                                                                  | `src/App.tsx:534,591,1007,1050`                               | code                                                                                           |

## 3. UI audit and improper practices

**UI**

- **No single design system.**
  - There are 34 CSS files totalling 8.6k lines, plus four overlapping token families (`--org-*`, `--v2-*`, `--ui-*`, and `--bg-*`/`--text-*`).
  - That gives 483 distinct hex colours and 23 font sizes, with 64 declarations at 10px or below (down to 7px).
  - There are 33 `!important` rules and ad-hoc z-index values from 1 to 230.
  - Legacy layers (`editorial-gallery.css`, `minimal-ui.css`, `v2.css`, `dark-theme.css`) override each other. Old navigation is hidden with `display:none` (`v2.css:209,235,458,559`) instead of being removed.
- **Every page has its own header.**
  - Catalogue: a hero header.
  - Collections: titled "Tags".
  - Boards: a legacy "PORTRAITS / People. Organized." block, a giant "ORGANISATION", breadcrumb buttons and three mode toggles.
  - Studio: "← Portraits · ORGANISATION · Saved locally".
  - Feedback: a letter-spaced brand line plus "Backup & Restore" and "← Portraits" buttons.
  - Appearance: no title at all.
  - Room: its own tab bar (Room / Portraits / Tags / Customise).
  - The "← Portraits" back buttons duplicate the rail.
- **Naming collides.**
  - Collections vs Tags vs Room vs Collection Room vs Smart Rooms.
  - Boards vs the Director's Desk "boards" ("All boards").
  - Catalogue vs Portraits, Appearance vs Customise, and Settings vs Section settings vs Appearance.
- **Icons:** `Icon.tsx` has 8 icons, so the rail reuses folder, sliders and grid for 10 destinations. The collapsed rail is unusable (`35-collapsed-1180.png`). Notes uses Unicode glyphs (☀ ★ ▤ ♲).
- **Catalogue screen:**
  - The header takes about 200px.
  - View buttons are tiny and low-contrast.
  - "Edit & tools" is a grab-bag that mixes editing modes, Undo/Redo, filters and Delete all.
  - The portrait count appears three times (rail badge, view bar, footer).
  - "Photos per row" controls repeat in every column.
  - The Navigator covers about a third of the canvas at 1000–1180px.
  - The initial view leaves about 145px of empty runway and cuts off the third column.
  - Names under the thumbnails are tiny condensed italics.
- **Full-window overlays:** Notes and Director's Desk cover the whole window and hide the rail, while every other tool is a page inside the shell.
- **Dialogs:**
  - The profile's rating row reads "Catalogue rating · Rating [Unrated] pick reject undecided", with a duplicate label and lowercase verbs.
  - There is both a "×" and a "Close profile" button, plus filler footers ("One portrait. Every collection.").
  - Add portrait uses "Adjust thumbnail…" as the way to add a photo.
  - The Tags picker shows a browser-default fieldset border, and says "No matching tags." when no tags exist yet.
  - Empty states mix Georgia and Cormorant serif with League Spartan.
- **Appearance page:** no title, a page scrollbar plus an inner card scrollbar, the letter "v" used as chevrons, and a duplicated "Choose from 36 pastels" row.
- **Backups:** jargon ("Three-column workspace transfer") and a second, inner scrollbar.
- **Feedback** shows two empty states side by side.
- **Review** upscales small thumbnails until they blur (`15-review.png`).
- **Command palette:** a flat list of "Action · …" rows, with no grouping, thumbnails or listbox semantics.
- **Open design question for the user:** the Thumbnail overlay is on by default, tinting every photo peach-pink at 22%. For a photo archive, consider defaulting it to off for _new_ profiles only. Never change existing saved settings.

**Code practices**

- `src/App.tsx` is a god component: 1,454 lines and 26 `useState` calls, about 45 props passed into `Toolbar`. The sidebar, theme toggle, Studio and Delete-all handlers are duplicated between `ArchiveRail`, `Toolbar` and the Zen bar. It also reads `window.innerWidth` during render without subscribing to resizes (`App.tsx:421`).
- 12 silent `catch(() => undefined)` blocks, and 106 places that show raw `String(e)` to the user.
- 14 hard-coded hex colours in TSX inline styles.
- The Rust side is in good shape: a tight CSP, a narrow asset scope, allow-listed SQL table names and broad tests. No changes are proposed there.

## 4. Prompts for Codex

Run them in order. Each one is self-contained and ends with a commit. Paste one prompt per Codex task.

### Prompt 1: Fix the verified interaction bugs (no redesign)

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md sections 1–2 first. Fix bugs B2, B3, B4, B5, B7, B8, B9 and B11 with no visual redesign.

- B3 (src/components/Modal.tsx): after showModal(), move focus to the element with data-autofocus or [autofocus], else the first form field, else the close button. Make React's autoFocus usage work everywhere Modal is used (the handover lists the affected components). Destructive dialogs must keep focus on their safe action (Cancel). Keep the existing focus trap and focus restoration.
- B2 (src/components/Toolbar.tsx): make "Edit & tools" close on Escape (returning focus to the trigger), on an outside pointerdown, and after any item is activated. Keep it a disclosure, or convert it to a proper menu button; keyboard access must work either way.
- B4 (src/features/power/CommandPalette.tsx): match the query against the entry's name only, not its "Action ·" or "Portrait ·" prefix. Rank names that start with the query first, then word starts, then substrings. Keep the 40-result cap. Replace the inline outline colour with a CSS class that uses tokens.
- B5: make Escape close Notes and Director's Desk, using their existing close paths so drafts flush as they do today. While either overlay is open, set the rest of the app `inert`. Restore focus to the rail item that opened it.
- B7: remove the "V2" badge (show V3 or no badge).
- B8: create one openSettings() in App.tsx that flushes settings and then opens the dialog. Use it from the rail, the Toolbar menu, the section menu and CustomisePage.
- B9: give the Boards search placeholder Boards-specific wording.
- B11: use one collapsed-rail width constant, and remove the stray {" "} text nodes.

Add Vitest regression tests for: Modal initial focus (field vs safe button), CommandPalette filtering and ranking, the Edit & tools menu closing (Escape, outside click, item click), and Escape closing Notes.

Run the full verification in section 1, including scripts/ui-capture.mjs, and check the screenshots. Commit as "Fix dialog focus, tool menu, palette search and overlay keyboard bugs" with the check results and the "Agent: Codex" trailer.
```

### Prompt 2: One token system and a working dark mode

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (bug B1 and the design-system notes in section 3).

Goal: one semantic token layer that every stylesheet uses, with correct light and dark values. Dark mode must be fully readable on every page.

1. In src/styles/tokens.css, define semantic tokens with light values under :root and dark values under :root[data-ui-theme="dark"]:
   - surfaces: canvas, app, panel, raised, rail, overlay
   - ink: ink, ink-muted, ink-subtle, ink-inverse
   - lines: line, line-strong
   - accent: accent, accent-ink
   - states: hover, selected, focus-ring, danger, danger-ink, success, warning
   - a shadow scale, a radius scale, a spacing scale (4px base)
   - a type scale (11, 12, 13, 14, 16, 20, 28, 40px)
   - a z-index scale (base, sticky, rail, popover, overlay, modal, toast)
2. Re-point --v2-*, --org-*, --ui-* and --bg-*/--text-* at the semantic tokens, so existing rules keep working. Then delete the [data-ui-theme="dark"] block in v2.css that re-declares light values (v2.css:506-518), and the per-page dark overrides that become redundant.
3. Never recolour user content: photos, saved section colours, collection themes, note colours and colour swatches stay as they are. Fullscreen image viewing stays black.
4. Contrast: body text must reach at least 4.5:1 and large text and UI boundaries at least 3:1, in both themes. Add a Vitest test that parses tokens.css and checks the contrast of the main ink/surface pairs in both themes.
5. Capture with scripts/ui-capture.mjs. Every dark-* screenshot must have readable titles, rail items, buttons and empty states. Compare against evidence/ui-study-2026-11-16/31-dark-catalogue-1180.png and 33-dark-boards.png.

No layout or redesign changes in this task. Run the full verification in section 1. Commit as "Unify design tokens and fix dark mode contrast" with the check results and the "Agent: Codex" trailer.
```

### Prompt 3: Break up App.tsx (no behaviour change)

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3, code practices).

Refactor src/App.tsx (1,454 lines, 26 useState) without changing any behaviour, text or DOM structure the native harnesses rely on:
- Extract src/app/AppShell.tsx (the rail, workspace container and providers) and src/app/CataloguePage.tsx (the toolbar, zen bar, canvas and footer).
- Extract a dialog host: one reducer or state object for the profile, editing, tagging, deleting, delete review, rename/delete category, adjusting, settings and command palette, instead of separate useState calls.
- Create shared action hooks (src/app/useAppActions.ts) for openSettings (flush then open), toggleTheme, openStudio(tab, id), deleteAllInFocus and the sidebar config, so ArchiveRail, Toolbar, the Zen bar and the command palette call the same functions. Remove the duplicated inline handlers.
- Subscribe to window resize for the sidebar width calculation instead of reading window.innerWidth during render.
- Keep every existing flush, close-barrier and reload ordering exactly as it is. Where order matters, add a comment that points to the test covering it.

All existing tests must pass unchanged. Add tests for useAppActions. The native suites and scripts/ui-capture.mjs screenshots must be pixel-equivalent to before; compare them. Commit as "Split App.tsx into shell, catalogue page, dialog host and shared actions (no behaviour change)" with the check results and the "Agent: Codex" trailer.
```

### Prompt 4: App shell, navigation and one page header

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3: page headers, naming, icons, rail fit). The user approved a visual redesign; workflows stay the same.

1. Icons: extend src/components/Icon.tsx with distinct inline SVG icons (24px grid, 1.5px stroke, currentColor, no new npm dependency) for catalogue, collections, boards, studio, desk, notes, feedback, backup, appearance, settings, search, plus, undo, redo, filter, select, zoom, navigator, review, fullscreen, more, close, chevron, check, warning, info and trash. Give every rail destination its own icon. Replace Unicode glyph icons (Notes uses ☀ ★ ▤ ♲) and letter "v" chevrons with these icons.
2. Rail (src/components/ArchiveRail.tsx and the rail CSS): it must fit at 1180×720 without scrolling (tighten spacing; the group labels may become hairline separators when space is short). In the collapsed state, show the icon with a tooltip and a visible focus style, and drop the empty bottom block. Keep the accessible names "Main navigation", "Dark mode", "Collapse sidebar" and "Expand sidebar", and every destination label.
3. Create src/components/PageHeader.tsx: an optional eyebrow, the title (h1), an optional description, a primary/secondary actions slot and an optional tabs slot. Use it on Catalogue, Collections, Boards, Studio, Feedback, Backups & recovery, Appearance and Room. Remove the per-page legacy headers:
   - Boards: the "PORTRAITS / People. Organized." block, the giant "ORGANISATION" and the breadcrumb buttons.
   - Studio: the "← Portraits ORGANISATION Saved locally" line.
   - Feedback: the brand line, plus its "Backup & Restore" and "← Portraits" buttons.
   - Room: its own Room / Portraits / Tags / Customise tab bar.
   - The redundant "← Portraits" back buttons. The rail is the navigation.
   Remove the legacy nav DOM that is currently hidden with display:none, instead of hiding it.
4. Keep the "Portrait catalogue." heading text (the harness uses it), or update the harness in the same commit.

Run the full verification in section 1 and check every light-* and dark-* screenshot at both sizes. Commit as "Unified app shell: distinct icons, compact rail and shared PageHeader" with the check results and the "Agent: Codex" trailer.
```

### Prompt 5: Notes and Director's Desk inside the shell, and consistent naming

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3: overlays, naming).

1. Make Notes and Director's Desk normal pages inside the app shell, with the rail visible and the active rail state set, instead of full-window overlays. Keep their persistence, draft-recovery and flush-on-leave behaviour: leaving the page must run the same code as the old close. Navigating away while a save is pending must behave exactly as closing did.
2. Naming in UI text only (no database, IPC or setting-key changes):
   - Use "Collections" everywhere the UI says Tags or Collection Room. Room becomes a tab ("Room") inside Collections.
   - Rename Director's Desk "boards" to "canvases" (Create canvas, All canvases), so they no longer collide with the Boards page.
   - Use "Appearance" instead of "Customise" everywhere.
   - Rename the Settings dialog "Catalogue settings" and make that the label wherever it is opened.
   Update the native harness selectors that change (for example 'Room view' and 'Search tags'), and list them in the commit body.
3. Make sure Escape, the rail and the command palette reach all of these pages.

Add tests for the navigation and the flush-on-leave paths. Run the full verification in section 1. Commit as "Notes and Director's Desk become shell pages; consistent Collections/Appearance naming" with the check results and the "Agent: Codex" trailer.
```

### Prompt 6: Catalogue workspace redesign

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3: catalogue screen). Preserve every catalogue behaviour: zoom tool, Ctrl+wheel and scrub zoom with a minimum of 44, momentum pan, Navigator, Zen, Reset view and Fit on screen, drag reorder and multi-move, selection mode, editing modes, filters, saved views, Undo/Redo, and section focus.

Redesign src/components/Toolbar.tsx, src/components/SectionColumn.tsx, the catalogue CSS and the canvas defaults:
1. Header: one compact row (about 64px). On the left, the title and count. In the middle, search. On the right, Import images (secondary) and Add portrait (primary). Below it, one toolbar row:
   - a segmented section filter with colour chips (All, Blush, Powder, Cream…)
   - the view controls as icon buttons with tooltips: Review, Navigator, Zoom, Reset view, Zen
   - visible Undo and Redo buttons (Ctrl+Z / Ctrl+Y, disabled when unavailable)
   - a "Mode" segmented control for Photo / Names / Folders editing modes (only one at a time, as today)
   - a "Tools" menu button for Select, Filters, Saved views, Compare and Catalogue tools, plus a separated danger group for "Delete all in <section>"
   Show the count in one place only; remove the duplicate footer count, and keep the footer just for mode status.
2. Section columns: move "Photos per row" and Auto into each column's "…" menu. Give the colour dot a label ("Column colour"). Names under the thumbnails use the UI font at 12px or more, with an ellipsis and a full-name tooltip.
3. Canvas: the first open and Reset view fit all visible sections without clipping a column and without the empty runway at the top and left (keep the runway when panning). The Navigator starts collapsed to a small floating button below 1400px width, and must never cover more than 20% of the canvas.
4. Keep the accessible names the harness uses ('Add portrait', 'Reset view', 'ALL', 'Search portraits', 'Review portraits', 'Zoom tool', 'Enter Zen Mode', section buttons by name, and the 'Portrait catalogue.' heading), or update the harness in the same commit.

Add tests for Undo/Redo shortcuts, the Tools menu keyboard behaviour and the mode exclusivity. Run the full verification in section 1, plus the zoom and pan related scripts under scripts/native-*.mjs that still apply to V3. Compare the new screenshots with evidence/ui-study-2026-11-16/01-catalogue.png, 30-catalogue-1180.png and 36-catalogue-1000.png. Commit as "Catalogue workspace redesign: compact header, toolbar, visible undo and fit-to-view" with the check results and the "Agent: Codex" trailer.
```

### Prompt 7: Profile, Add portrait, Review and the command palette

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3: dialogs, review, palette).

1. Portrait profile (src/features/profile/*):
   - Use two columns: the photo with "Review photo" and "Paste photo", and the details in titled groups (Rating, Photo album, Folder links, Collections).
   - Turn rating into a segmented control (Pick / Reject / Undecided) and keep the numeric rating select. Remove the duplicated "Catalogue rating · Rating" label.
   - Keep one close control (×), and remove the filler footer copy.
   - Show the photo in its natural aspect without grey letterbox bars.
2. Add/Edit portrait (src/components/PortraitDialog.tsx):
   - The photo control reads "Add photo…" or "Change photo…".
   - Name gets initial focus (this relies on the Prompt 1 fix).
   - The Tags fieldset uses the shared field styles.
   - With no collections at all, show "No collections yet. Type a name to create one" instead of "No matching tags."
   - The dialog fits at 720px height without an inner scrollbar where possible.
3. Review (src/features/review/*):
   - Make the toolbar compact: Prev/Next and the position, the rating segmented control, Auto-advance and Fullscreen, with the shortcuts hint in a tooltip.
   - Never upscale an image beyond 2× its natural size. Centre it, and show "Thumbnail preview, low resolution" when only a thumbnail exists.
4. Command palette:
   - Group results under headings (Actions, Collections, Projects, Smart Rooms, Portraits), with small thumbnails for portraits.
   - Use listbox/option semantics with aria-activedescendant, keeping focus in the input.
   - Return to the top result whenever the query changes.
   - Keep the shortcut hint.

Add tests for the profile rating control, the palette grouping and keyboard behaviour, and the review image scaling rule. Run the full verification in section 1, and compare with 10-profile.png, 15-review.png, 16-add-portrait.png and 12-command-palette.png. Commit as "Redesign profile, portrait dialog, review and command palette" with the check results and the "Agent: Codex" trailer.
```

### Prompt 8: Secondary pages polish

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3). Use the PageHeader and tokens from the earlier prompts.

- Appearance: a real title. One scroll container per page (no inner card scroll). Use the icon chevrons. Remove the duplicated "Choose from 36 pastels" row by making it part of the colour control. Group the sections as Theme, Column colours, Fonts, Photo display and Advanced.
- Backups & recovery: one scroll container. Plain-language section titles; for example, "Three-column workspace transfer" becomes "Move your catalogue to another computer", with the details behind a "How it works" disclosure. Align the "When" and "Keep" controls on one row. Keep the button texts the harness uses ('+ Create backup', 'Open backup…', 'Preview / Restore'), or update the harness.
- Feedback: one empty state, not two. The editor pane appears only when a note is selected or being created.
- Boards: the shared editing-mode control and toolbar from Prompt 6 instead of the three stacked toggles. Keep the 'New item' dialog name the harness uses.
- Studio: the tabs use the shared tabs style. Empty states use the shared EmptyState component (create it: icon, title, one line, one action).
- Typography: remove Georgia, Cormorant, Bodoni and Playfair from UI chrome. Keep them only where the user chose them for content (portrait names, Appearance font choices). No UI text below 11px.

Run the full verification in section 1 and check every page's screenshots in both themes. Commit as "Polish Appearance, Backups, Feedback, Boards and Studio pages" with the check results and the "Agent: Codex" trailer.
```

### Prompt 9: Notifications and user-facing errors

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (bug B10).

1. Replace the single notice string with a small notification store, with severity info, success, warning or error.
   - Info and success auto-dismiss after 5 s, pausing while hovered or focused. Warnings and errors stay until dismissed.
   - Each toast has a close button, sits in a region with aria-live (polite for info/success, assertive for errors), and stacks up to 3.
   - Keep setNotice(string) working as an info-level adapter, so existing call sites keep compiling.
2. Add src/services/errors.ts with userMessage(error, fallback). It strips "Error: " prefixes, maps known Tauri/IPC failures to plain language and never shows "[object Object]". Convert the call sites that currently show String(e) to the user, starting with catalogue, backups, import and folder actions, and use error severity.
3. Review the 12 silent catch(() => undefined) blocks. Keep the ones that are intentionally silent, with a one-line comment saying why, and report the rest.
4. Boards has its own toast (BoardsPage.tsx); move it to the shared store.

Add tests for the store (timers, pause on hover, stacking) and for userMessage. Run the full verification in section 1. Commit as "Notification system with severity and plain-language errors" with the check results and the "Agent: Codex" trailer.
```

### Prompt 10: CSS consolidation and clean-up

```text
Read AGENTS.md and docs/HANDOVER-UI-2026-11-16.md first (section 3, design system). Do this last, after Prompts 1–9.

- Remove the dead layers and overrides that the redesign has made obsolete: legacy rules in editorial-gallery.css, minimal-ui.css, v2.css and dark-theme.css, and selectors for DOM that no longer exists. Check each with the screenshots, since the CSS has no test coverage.
- Targets: no `!important` outside the reduced-motion rule; every colour in chrome CSS comes from tokens (user content colours excepted); font sizes from the type scale; z-index values from the z-index tokens.
- Add an npm-free check script, scripts/css-audit.mjs, that reports !important count, raw hex colours outside tokens.css and theme files, font sizes off the scale, and z-index values off the scale. Run it as part of `npm run verify` only if the user approves changing the verify script; otherwise document how to run it in AGENTS.md's shared tooling section, as that section requires.

Screenshots in both themes and both sizes must match the post-Prompt-9 screenshots except for intended fixes. Run the full verification in section 1. Commit as "Consolidate CSS onto design tokens and remove legacy layers" with the check results and the "Agent: Codex" trailer.
```
