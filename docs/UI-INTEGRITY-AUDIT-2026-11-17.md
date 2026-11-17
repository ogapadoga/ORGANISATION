# UI integrity audit - 2026-11-17

## Scope and baseline

Starting commit: `0944296`. Working tree clean; work performed on main in
C:\Codex\ORGANISATION-V3. V1/V2, installed apps, Windows settings, shortcuts,
file associations and everyday libraries were not changed. Runtime checks use
marked disposable test-data profiles through verification-session.mjs or its
seeded debug counterpart. No dependency, lockfile, schema or IPC changes.

The baseline passed npm run verify (376 frontend and 136 Rust tests), CSS audit
and its tests. Baseline ui-capture produced 36 screenshots with no page errors.
Recent font-upload and catalogue/button-spacing changes were inspected first.

## Architecture and inventory

React 19 / TypeScript renders in a single Tauri 2 WebView2 window. Rust provides
typed IPC and transactional SQLite repositories. AppShell supplies appearance
and workspace contexts; AppPages/DialogHost
route catalogue, feature pages and dialogs. SettingsWriter, pending workspace
tasks and close barriers own accepted-write sequencing. The catalogue uses a
virtualized canvas and explicit zoom/pan geometry. CSS uses semantic tokens,
shared shell styles and feature styles in an ordered cascade. Native dialog
and popover top layers coexist with positioned ActionsMenu and floating panels.
Vitest/Testing Library covers component/state behaviour; Cargo tests cover
repositories/recovery; Playwright/CDP exercises real native builds.

| Area                  | Investigation performed                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Main pages            | Catalogue, Collections, Boards, Studio, Director's Desk, Notes, Feedback, Backups, Appearance: both themes and both standard sizes.                                                                                                                          |
| Catalogue tools       | All ten tabs: history, trash, bulk edit, filters, folder links, duplicates, saved views, compare, custom fields, contact sheets. Selected two actual cards, checked count and bulk entry, traversed tabs, inspected screenshots.                             |
| Shared overlays       | Modal focus and restoration code/tests; Tools disclosure dismissal; context-menu keyboard dismissal; column popup resize and colour-picker scroll geometry.                                                                                                  |
| Portrait workflows    | Add, Profile, Review, fullscreen, palette groups/keyboard, rating propagation, uploaded TTF/OTF persistence and reset. Existing targeted native suites rerun.                                                                                                |
| Studio and writing    | All six Studio tabs; empty states; Boards modes; Feedback editor visibility; Notes/Director navigation, Escape and delayed-write races.                                                                                                                      |
| Canvas and navigation | Eight seeded debug suites: zoom-pan, zoom-stability, scrubby-zoom, pan-runway, pan-momentum, momentum-panel, fit-screen, zen-mode. Includes 1,000-portrait fixtures.                                                                                         |
| Persistence/recovery  | Native catalogue and race suites: SQLite/restart, imports, move/Undo/Redo, Boards/Notes/Studio persistence, failed refresh, delayed relink, backup preview/cancel, merge/replace and corrupt archive rejection.                                              |
| Dynamic fixtures      | Empty and one-portrait catalogues; long Unicode name; corrupt import rejection; removed/corrupt app-owned thumbnail; Delete-word/acknowledgement/password guards; successful category-scoped deletion followed by restore; linked-folder sentinel preserved. |
| Scale matrix          | 1180x720 and 1520x940, light/dark, device scale factors 1/1.25/1.5/1.75/2 through CDP. 260 page/dialog/menu geometry snapshots plus targeted resize/scroll probes.                                                                                           |

Searches covered positioned layouts, fixed/minimum dimensions, negative margins,
shared action containers, geometry measurement, resize/scroll subscriptions,
selection validity, destructive confirmation and asynchronous navigation paths.
Suspicious patterns were treated as leads, not automatically rewritten.

## Confirmed defects and corrections

| ID   | Severity | Symptom and root cause                                                                                                                                                                     | Correction                                                                                                                                                                                           |
| ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-1 | Medium   | Cream column options opened at 1520px retained x=1184 after narrowing to 1180px, leaving the whole panel off-screen. ColumnMenu positioned only on click using assumed 260x190 dimensions. | Measure actual open panel/trigger geometry, clamp/flip within viewport using spacing token, observe panel resize, respond to window resize and captured scrolling, clean listeners on close/unmount. |
| UI-2 | Medium   | Colour picker stayed at x=892 while its trigger moved from x=896 to x=800 when catalogue scrolled. Only window resize was subscribed.                                                      | Capture scroll updates and observe panel-size changes; remove both subscriptions on teardown. Existing colour values, focus and dismissal remain unchanged.                                          |
| UI-3 | Low      | Empty section Add/Import buttons touched. Inline sibling buttons had no layout gap.                                                                                                        | Shared wrapping button row with spacing-2; centred in the empty state.                                                                                                                               |
| UI-4 | Low      | Uploaded-font Upload/Use default buttons touched. Same inline-sibling pattern.                                                                                                             | Use the same wrapping button row; preserve upload/reset handling and states.                                                                                                                         |

UI-5 (Medium): screenshot review of the corrected popup exposed unreadable
"Photos per row" text in dark mode. The control still used section-ink from
its former placement on saved section colours, although it now sits on a
neutral panel. Its text now uses ink and its invalid-input border uses danger.
Only interface controls change; saved content colours are preserved. The
native matrix now measures label/panel contrast (at least 4.5:1) in both themes
at every tested scale and captures the open popup.

No broad structural refactor was needed. Fixes are separated into popup geometry
action-row spacing and popup contrast commits, each within the requested five-file limit.
Intentional joined segmented controls were preserved. Disabled destructive
controls were not enabled or restyled to imply availability.

## Files

Popup correction: src/components/ColumnMenu.tsx,
src/components/ColumnMenu.test.tsx,
src/features/customise/ColumnColourPicker.tsx, scripts/native-ui-integrity.mjs.
The native script retains the scale/geometry matrix and fails on root overflow,
out-of-bounds overlays or a stale scrolled colour-picker anchor.

Contrast correction: src/styles/editorial-gallery.css and the rendered contrast
assertions in scripts/native-ui-integrity.mjs.

Spacing correction: src/components/SectionColumn.tsx,
src/features/customise/PortraitFontControl.tsx, src/styles/globals.css,
scripts/native-portrait-fonts.mjs. Font acceptance additionally measures action
gaps and captures Appearance. The disposable edge-case harness measures empty
section action spacing.

## Second pass

After the first resize reproduction, independently revisited adjacent geometry
implementations and conditional content. This found the colour-picker scroll
failure and the empty/font action groups. Examined ActionsMenu's existing resize
observer and edge clamping, Modal focus trap/restoration, selection ID pruning,
PhotosPerRow input behaviour, Navigator coordinates, Momentum viewport bounds,
and frozen delete scope/password checks. Traversed every Catalogue tools tab
with selection active and exercised corrupt/missing media and recovery.
Inspecting the repaired popup also exposed UI-5, which was then corrected and
checked with rendered contrast measurements. No functional data-loss defect
was reproduced in these tests.

## Verification and evidence

Final validation: **PASS** for all required checks. No unresolved confirmed
application defect from this audit remains. Broader coverage limits below are
not claimed as tested.

| Check                             | Result / evidence                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm run verify                    | PASS: 377 frontend tests, 136 Rust tests; formatting, ESLint, TypeScript, Vite build, Rust format and Clippy. `evidence/integrity-audit/contrast-verify.log`                                |
| CSS audit and node test suite     | PASS: 34 stylesheets, no findings, five !important declarations all restricted to reduced motion; 3 audit tests. `contrast-css.log`, `contrast-css-tests.log`                               |
| Portable release                  | PASS: `contrast-build.log`; rebuilt executable below.                                                                                                                                       |
| Native integrity matrix           | PASS: 260 page/dialog/menu observations plus resize/scroll probes; no root overflow or out-of-bounds overlays; column label contrast >=4.5:1. `evidence/stabilization/ui-integrity-D8WHVy/` |
| Final ui-capture                  | PASS: 36 screenshots, zero page errors; all main-page captures visually reviewed in both themes and sizes. `evidence/stabilization/ui-capture-0Phvl3/`                                      |
| Native catalogue + workflow races | PASS on the final executable: `accepted-native.log`, `accepted-races.log`.                                                                                                                  |
| Seeded catalogue interactions     | PASS: all eight scripts listed in scripts/README-V3.md; debug build and individual logs under evidence/integrity-audit.                                                                     |
| Targeted feature suites           | PASS: catalogue-workspace, portrait-dialogs, page-polish, notifications, portrait-fonts. Font action gaps/backup/reopen also passed after spacing fix in `portrait-fonts-ysu1lv/`.          |
| Conditional and failure fixtures  | PASS: all ten tool tabs in both sizes/themes; context-menu keyboard dismissal; edge cases and empty button gaps in `integrity-edge-cases-0sK9J1/`.                                          |
| Dependency audit                  | PASS: zero vulnerabilities; two existing allowed Linux GTK warnings. `cargo-audit.log`                                                                                                      |
| Git diff whitespace check         | PASS; fixes committed separately with check results and Agent: Codex trailers.                                                                                                              |

Fix commits: `c3ceb01` (popup geometry), `eff6ea7` (action-row gaps),
`69f6666` (popup contrast). Each fixes one defect class, touching four, four
and two files respectively. No npm command/configuration was changed.

Executable: `C:\Codex\ORGANISATION-V3\src-tauri\target\release\organisation-v3.exe`

SHA-256: `C93CD2DFF86283032F606D1E9560F29D14A93727A6362FB81641BFC1DD82C693`

Repeat the new geometry gate with:

```powershell
node scripts/native-ui-integrity.mjs src-tauri/target/release/organisation-v3.exe
```

For a separate manual preview, use the existing isolated launcher:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\launch-test.ps1 -ProfileName integrity-preview
```

The source build remains version 0.3.32. The executable was built from the final
application source before the documentation-only audit receipt commit.
Raw logs and disposable supplementary harnesses: evidence/integrity-audit/.
Baseline capture: evidence/stabilization/ui-capture-1JP7w5/.
Pre-fix geometry reproduction: evidence/stabilization/ui-integrity-72ucBr/.
Colour scroll reproduction: evidence/stabilization/colour-anchor-FJUfy7/.
Conditional tools: evidence/stabilization/integrity-tools-ZUzlJh/.
Portrait dialogs: evidence/stabilization/portrait-dialogs-9YLgVE/.
Studio/page checks: evidence/stabilization/page-polish-iRDeDU/.

The initial exploratory harness needed selector corrections for Director's Desk
and ALL, subpixel tolerance, and canonical Windows path-prefix normalization.
Those were harness issues, not application failures. No gate was weakened.
All mutation targets were checked under the disposable profile before access.

## Limits and assessment

This is a bounded engineering audit, not proof that every possible UI/data state
is defect-free. Device-scale emulation does not certify physical monitor moves,
Windows non-client rendering, native file-picker layout, assistive technology
or OS display scaling; those were not changed or tested. The supported minimum
window is 1180x720; native catalogue coverage also exercised 1000px as a stress
case. No claim is made for smaller unsupported windows.

Large-catalogue coverage reaches 1,000 seeded portraits, not arbitrary library
size. Missing/corrupt thumbnails and invalid imports were exercised; exhaustive
codec fuzzing, every pathological filename, actual disk-full/hardware faults,
physical touchpad gestures and prolonged soak tests remain outside this run.
Race tests simulate delayed/failed replies rather than slowing the real disk.
Screen inspection covered the main pages, representative dialogs, all tools
and Studio tabs; it does not certify every tooltip or every possible collection
content/theme permutation. No broad refactor proposal was necessary.

Existing non-blocking Vite chunk-size warning remains. cargo audit reports zero
vulnerabilities and the two documented allowed Linux GTK warnings (glib and
proc-macro-error); neither is compiled into this Windows build.
