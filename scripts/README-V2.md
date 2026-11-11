# Supported V2 development and verification

Keep one writer and one build at a time per checkout. For simultaneous work, create a separate branch and worktree from the intended commit. Install dependencies in that worktree with `npm ci`. Each checkout owns its `node_modules`, `dist`, `src-tauri/target`, `test-data`, `evidence` and `artifacts`. Check `git status --short` before editing and before staging.

From the root of the chosen checkout, run the locked checks.

```powershell
npm ci
npm run check
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib
```

`npm run check` stops on the first failed formatter, linter, typecheck, test or build. Vitest discovers only suites under `src`. The production frontend build also prepares the `dist` required by the native build fingerprint.

Run `npm run dev:desktop` to launch a disposable desktop profile. Set `ORGANISATION_V2_DEV_PORT` to a different unused port when another checkout uses 1420. The wrapper creates a fresh marked profile and temporary directory under that checkout's `test-data`. The direct Tauri debug binary refuses to start without a validated fixture. `npm run dev` remains the frontend-only Vite server.

For a separate release-profile verification build, run the following in an isolated checkout. Use PowerShell 7 and Python with Pillow for the Viewer fixtures.

```powershell
$verify = New-Item -ItemType Directory -Path ('test-data\build-' + [guid]::NewGuid().ToString('N'))
$config = Join-Path $verify.FullName 'verification.json'
'{"app":{"windows":[{"title":"ORGANISATION V2 isolated verification","width":1520,"height":980,"minWidth":1180,"minHeight":720,"dragDropEnabled":false}]}}' | Set-Content -LiteralPath $config -Encoding utf8NoBOM
npm run tauri -- build --config $config --no-bundle -- --locked
$verificationExe = Join-Path $verify.FullName 'organisation-v2-verification.exe'
Copy-Item -LiteralPath src-tauri/target/release/organisation-v2.exe -Destination $verificationExe
npm run test:native -- $verificationExe
npm run test:viewer -- $verificationExe
node .tools/verify-workflow-races.mjs $verificationExe
```

Build a candidate from a clean local commit with `pwsh -NoProfile -File scripts/build-candidate.ps1`. It stages the executable, installer, build log, input manifest and SHA-256 receipt under `artifacts/stabilization/<commit>`. Use the exact candidate executable path in the same three verification commands. The packaged app uses its ordinary V2 identity on normal launches. The harness opts in to a marked profile under the build checkout and requires the executable to advertise support before launch. Each run uses a fresh profile, scratch directory, CDP port and evidence directory. The harness verifies the WebView session marker before sending any commands.

Only the current commands above and the root package checks are supported for this milestone. Other scripts are historical. Some still contain V1 paths, inherited environment variables or assumptions about everyday data. In particular, the historical `smoke-production-v2.mjs` and V1 native, import, stress and release scripts should remain inactive. The current tests use real SQLite and Tauri IPC, with explicit simulated picker replies in the race harness.
