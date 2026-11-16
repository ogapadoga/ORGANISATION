# CSS consolidation after Prompt 9

The cleanup removes 46 obsolete top-level selector entries and 19 obsolete
branches from grouped selectors. These covered the former gallery sidebar,
brand, duplicate heading/count/action/footer elements, old toast and removed
page navigation. The obsolete dark-theme.css file is removed; its live
Appearance choice styles now belong to customise.css. Active rules in
editorial-gallery.css, minimal-ui.css and v2.css remain because current catalogue,
shell, popup and feature elements still use them. Their cascade order is kept.

Fixed media and content palette values now live in tokens.css without changing
those values between themes. Saved collection themes retain their own palette
and user-selected typography. Fullscreen viewing remains black. Local stacking
levels have named tokens with the previous numeric values, preserving order.

Forced overrides were replaced with selectors scoped to their actual consumers:
checkbox labels, saved note colours, Director controls and canvas interaction
cursors. Only five reduced-motion declarations retain !important (three global,
two collection-theme animation rules).

Intentional visual differences are typography normalization: remaining literal
chrome font sizes use the nearest existing 11/12/13/14/16/20/28/40px token.
This includes older empty-state headings, glyphs, dialog headings and the brand
monogram. Layout geometry, saved content colours, images and workflows are not
redesigned. Responsive user-selected collection typography remains independent.

## Checks

- node scripts/css-audit.mjs: npm-free, read-only audit of src CSS; JSON output,
  nonzero exit status for findings. Palette files are explicit exceptions for
  colour constants and user typography, not for stacking or !important.
- node --test scripts/css-audit.test.mjs: audit regression fixtures.
- node scripts/native-css-consolidation.mjs src-tauri/target/release/organisation-v3.exe:
  disposable native computed-style checks in both themes for note palettes,
  checkbox rows and Director controls.
- Standard verification, native workflows, before/after page captures, portrait
  dialogs and catalogue zoom/pan/Fit/Zen checks also apply.

The standalone audit found 207 findings and 33 !important declarations in the
Prompt 9 baseline; after cleanup there are zero findings and five reduced-motion
!important declarations. npm run verify is unchanged; AGENTS.md documents the
separate audit commands. Local evidence is in evidence/prompt10.

## Verification result

PASS: npm run verify (80 Vitest files, 374 tests; Rust format, Clippy and
135 library tests), portable release build and locked debug build. PASS: native
persistence/backup/restore, workflow races, CSS computed styles in both themes,
portrait dialogs, and all eight zoom/pan/Fit/Zen scripts. PASS: standalone CSS
audit (34 files, zero findings) and its three Node regression tests.

PASS: 36 before and 36 after page captures at 1180x720 and 1520x940 in both
themes, with zero page errors. All page contact sheets and 21 dialog/review
captures were visually inspected. Differences follow the intended type-scale
normalization: catalogue heading height shifts the photo grid slightly, older
empty-state text and Director headings change size, and the smaller Notes empty
state removes its unnecessary scrollbar at 720px. No unexpected clipping or
colour changes were found. Baseline: ui-capture-5NU4IG; final: ui-capture-qefNZd;
dialogs: portrait-dialogs-J4kEy4 (all under evidence/stabilization).

PASS: cargo audit, zero vulnerabilities and the two existing allowed Linux GTK
warnings for glib (RUSTSEC-2024-0429) and proc-macro-error (RUSTSEC-2024-0370).
Existing Vite bundle-size and mixed-import warnings remain. No required check
was skipped. Runtime receipts and logs are retained under evidence/prompt10.
