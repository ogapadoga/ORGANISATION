# ORGANISATION-V3 UI release candidate acceptance � 2026-11-16

Status: PASS for the local Windows portable candidate and the tested workflows.
No reproducible application regression was found. No production code, CSS,
Rust, schema, dependencies or version numbers changed in this acceptance pass.

## Build identity

- App version: 0.3.32; storage identity: com.local.organisation.v3.
- Application source commit: 5535d153afd13ce7bef195903a987bddb1dae202.
- This receipt's commit adds only acceptance coverage and documentation.
- Executable: `C:\Codex\ORGANISATION-V3\src-tauri\target\release\organisation-v3.exe`.
- SHA-256: `f37f978ebc83083b5d666912c5c4dc2445c35a6aa0e798f581d4306efe7360fa`.
- Runtime versions checked: Node 24.13.0, npm 11.6.2, Cargo 1.94.0.
- Build command: `npm run build:portable` (locked Cargo dependencies).

## Results

| Check                                          | Result                                                                                                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm run verify                                 | PASS: frontend format, lint, types, build; 80 Vitest files / 374 tests; Rust fmt, locked Clippy, 135 library tests                                                                                                                            |
| Portable release build                         | PASS                                                                                                                                                                                                                                          |
| Native catalogue suite (scripts/verify-v3.mjs) | PASS: search, portrait creation, image ownership, collection assignment, move/undo/redo, Boards/Notes/Feedback/Studio data, settings close barriers, navigation, backup inspection/merge/replace, failed-restore safety, normal close/restart |
| Workflow race suite                            | PASS: portrait saves, collection creation, Board save/relink, Studio saves, Notes/Director drafts on navigation and Escape, exclusive backup preview, fixture preservation                                                                    |
| Portrait dialogs                               | PASS: Profile decision reaches Review; Review rating 4 and Reject decision survive reopening Profile, in both themes and sizes; image scale/fullscreen black, Name focus, palette grouping/keyboard                                           |
| Page polish                                    | PASS: Appearance/Backups scroll ownership, Feedback editor visibility, Boards mode exclusivity; all six Studio tabs captured                                                                                                                  |
| Notifications                                  | PASS: simulated native Boards read failure produces persistent plain-language error; keyboard dismissal                                                                                                                                       |
| CSS computed styles                            | PASS: both themes, saved note colours, checkbox rows, Director controls                                                                                                                                                                       |
| Catalogue workspace                            | PASS: compact header, controls, name size, Navigator, keyboard popovers at 1520, 1180 and 1000px                                                                                                                                              |
| CSS audit                                      | PASS: 34 files, zero findings; five reduced-motion important declarations                                                                                                                                                                     |
| CSS audit tests                                | PASS: three Node regression tests                                                                                                                                                                                                             |
| Screenshots                                    | PASS: 36 rail-page captures, 21 dialog/review captures, 24 Studio-tab captures, six catalogue captures and two notification captures inspected                                                                                                |
| cargo audit                                    | PASS: zero vulnerabilities; two existing allowed warnings below                                                                                                                                                                               |
| git diff --check                               | PASS                                                                                                                                                                                                                                          |

The portrait harness now explicitly checks both directions of Profile/Review
rating consistency. Its documentation was updated. No application fix was needed.

## Visual comparison and evidence

The before baseline is `evidence/stabilization/ui-capture-qefNZd` from the same
application source at completion of Prompt 10. The new capture is
`evidence/stabilization/ui-capture-EgEoWf`: light/dark at 1180x720 and 1520x940,
36 screenshots and zero page errors. 33 images are pixel-identical. The three
remaining image pairs were inspected side by side; differences are confined to
rail/edge/control rendering, with no visible layout, content or readability
regression. No visual redesign was made.

Logs, contact sheets and the pixel comparison are under
`evidence/release-acceptance-2026-11-16`. Detailed native reports:

- native: `evidence\stabilization\catalogue-HMsiCi`
- races: `evidence\stabilization\workflow-races-qtPcuM`
- dialogs: `evidence\stabilization\portrait-dialogs-P5xhc3`
- pages: `evidence\stabilization\page-polish-2HBCBS`
- notifications: `evidence\stabilization\notifications-K1g2eL`
- css: `evidence\stabilization\css-consolidation-shxC0m`
- catalogue: `evidence\stabilization\catalogue-workspace-Goa8a2`

## Known limitations and exclusions

- Existing Vite bundle-size and mixed static/dynamic import warnings remain.
- cargo audit retains allowed Linux GTK warnings: glib 0.18.5,
  RUSTSEC-2024-0429; proc-macro-error 1.0.4, RUSTSEC-2024-0370.
- Native suites combine real UI and real IPC/SQLite operations; picker responses
  and error/race timing are simulated where documented by the harness. Windows
  file-picker transport and Explorer dispatch were not manually exercised.
- Installation, signing, shortcuts, file associations and an everyday-library
  migration were SKIPPED/outside this portable acceptance scope. This receipt
  does not certify an installer or a production-library migration.
- Supplemental debug zoom/pan/Fit/Zen suites were not rerun in this pass: their
  prior PASS is recorded in evidence/prompt10, and application code is unchanged.
  They are not presented as fresh acceptance results.
- Fixtures are disposable under test-data. V1/V2, everyday data and installed
  applications were not changed. No required portable acceptance gate failed.

## Safe review launch

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\Codex\ORGANISATION-V3\scripts\launch-test.ps1" -ProfileName release-candidate-review
```

This opens the rebuilt executable with a marked profile under
`C:\Codex\ORGANISATION-V3\test-data\release-candidate-review`.
The executable path is a build output and can be replaced by a later build;
compare its SHA-256 with this receipt when identifying this candidate.
