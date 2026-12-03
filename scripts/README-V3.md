# ORGANISATION-V3 development and native verification

Run the build and checks from the root of this checkout as documented in the [README](../README.md). Each checkout owns its own `node_modules`, `dist`, `src-tauri/target`, `test-data`, `evidence` and `artifacts`. Use one build at a time per checkout.

The catalogue and workflow native harnesses accept an explicit release executable under this checkout's `src-tauri/target/release`, `artifacts` or `test-data`. They verify the executable identity and isolated-profile support before launching it. Each run creates a marked library, scratch directory, WebView debugging session on loopback and evidence directory. The harness verifies the WebView session marker before sending UI or native IPC commands. The workflow suite uses real SQLite and Tauri IPC with simulated folder-picker replies for the race cases.

Run `pwsh -NoProfile -File scripts/build-candidate.ps1` from a clean commit to build an NSIS candidate. The script stages the executable, installer, build log, build input manifest and SHA-256 receipt under `artifacts/stabilization/<commit>`, then exports the packaged release to the Personal Launcher. Pass the resulting candidate executable to the same two harnesses.

For interactive verification, `scripts/launch-test.ps1` opens a named profile under `test-data`, creating the marker on the first launch. Use generated fixtures or the bundled sample images.

The catalogue interaction suites below have been migrated to V3. They use the current checkout's `src-tauri/target/debug/organisation-v3.exe`, because their 50/1,000-portrait fixture generators require a debug build. `native-interaction-session.mjs` verifies that executable's identity, creates a marked disposable profile and assigns a unique loopback WebView session. Run them sequentially after the build:

```powershell
npx --no-install tauri build --debug --no-bundle -- --locked
node scripts/native-zoom-pan.mjs
node scripts/native-zoom-stability.mjs
node scripts/native-scrubby-zoom.mjs
node scripts/native-pan-runway.mjs
node scripts/native-pan-momentum.mjs
node scripts/native-momentum-panel.mjs
node scripts/native-fit-screen.mjs
node scripts/native-zen-mode.mjs
node scripts/native-gallery-wall.mjs
```

These suites write their named `*-native.json` reports and screenshots under `evidence`. Restart tests reuse their disposable WebView profile, matching a normal V3 restart. Reset view uses a compact 16px home inset and fits the roster subject to the minimum zoom of 44. Fit on Screen retains its original 100% zoom behaviour. `native-gallery-wall.mjs` (2026-12-03) switches the catalogue to the Gallery Wall display, checks the 2px photo gap, hidden names that appear on hover, that five photos per row in a focused Zen wall span the window width (a focused wall's Reset view is Fit on Screen at 100%, scrolling vertically), and that the native settings allowlist accepts and restores `catalogue_display` after a restart. It writes `evidence/stabilization/gallery-wall-*.png` and `gallery-wall-native.json`. A presentation-only flag in the profile's WebView storage fits the inherited default once on first open; later saved zoom values, including 96, remain persistent.

`node scripts/native-catalogue-workspace.mjs src-tauri/target/release/organisation-v3.exe` additionally checks the compact header, toolbar, section framing, readable name sizes, removal of Navigator and Review controls, and keyboard popovers at 1520, 1180 and 1000px widths. It captures the catalogue in both themes under `evidence/stabilization`.

The V2 verification guide and earlier release scripts are retained as historical references. The historical production smoke tests and V1 native, import, stress and release scripts refer to earlier builds or storage layouts. Use the current entry points above for V3.

`node scripts/native-portrait-dialogs.mjs src-tauri/target/release/organisation-v3.exe` checks profile rating and decision persistence, absence of the old Review photo entry point, portrait form focus and fit, and palette grouping and keyboard focus in both themes at 1520x940 and 1180x720.

`node scripts/native-page-polish.mjs src-tauri/target/release/organisation-v3.exe` checks Appearance and Backups scroll ownership and Boards mode exclusivity, and captures every Studio tab in both themes at 1520x940 and 1180x720 using a disposable profile.

`node scripts/native-notifications.mjs src-tauri/target/release/organisation-v3.exe` simulates a Boards read failure in a disposable native profile, checks persistent plain-language error notification and keyboard dismissal, and captures it in both themes.

`node scripts/css-audit.mjs` audits CSS without npm packages; run its regression fixtures with `node --test scripts/css-audit.test.mjs`. `node scripts/native-css-consolidation.mjs src-tauri/target/release/organisation-v3.exe` checks the cascade replacements in a disposable native profile. See `docs/CSS-CONSOLIDATION-2026-11-16.md`.

`node scripts/native-ui-integrity.mjs src-tauri/target/release/organisation-v3.exe`
checks page/dialog/menu bounds in both themes at 1180x720 and 1520x940 with
CDP device scale factors 1, 1.25, 1.5, 1.75 and 2. It also checks column menu
resize containment, column colour picker scroll anchoring and rendered label
contrast. It uses the same marked disposable V3 session and changes no Windows
settings. See `docs/UI-INTEGRITY-AUDIT-2026-11-17.md` for audit coverage and limits.
