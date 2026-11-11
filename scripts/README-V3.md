# ORGANISATION-V3 development and native verification

Run the build and checks from the root of this checkout as documented in the [README](../README.md). Each checkout owns its own `node_modules`, `dist`, `src-tauri/target`, `test-data`, `evidence` and `artifacts`. Use one build at a time per checkout.

The three native harnesses accept an explicit release executable under this checkout's `src-tauri/target/release`, `artifacts` or `test-data`. They verify the executable identity and isolated-profile support before launching it. Each run creates a marked library, scratch directory, WebView debugging session on loopback and evidence directory. The harness verifies the WebView session marker before sending UI or native IPC commands. The workflow suite uses real SQLite and Tauri IPC with simulated folder-picker replies for the race cases.

Run `pwsh -NoProfile -File scripts/build-candidate.ps1` from a clean commit to build an NSIS candidate. The script stages the executable, installer, build log, build input manifest and SHA-256 receipt under `artifacts/stabilization/<commit>`. Pass the resulting candidate executable to the same three harnesses.

For interactive verification, `scripts/launch-test.ps1` opens a named profile under `test-data`, creating the marker on the first launch. `-ImageViewer` opens the standalone Viewer. Use generated fixtures or the bundled sample images.

The V2 verification guide and earlier release scripts are retained as historical references. The historical production smoke tests and V1 native, import, stress and release scripts refer to earlier builds or storage layouts. Use the current entry points above for V3.
