param([Parameter(Mandatory=$true)][string]$Phase)
$ErrorActionPreference='Stop'
& npm run format
if($LASTEXITCODE -ne 0){throw 'Formatting failed'}
& npm run check
if($LASTEXITCODE -ne 0){throw 'Frontend checks failed'}
& cargo fmt --manifest-path src-tauri/Cargo.toml
if($LASTEXITCODE -ne 0){throw 'Rust formatting failed'}
& cargo test --manifest-path src-tauri/Cargo.toml
if($LASTEXITCODE -ne 0){throw 'Rust tests failed'}
& npm run tauri -- build --debug --no-bundle
if($LASTEXITCODE -ne 0){throw 'Native development build failed'}
Add-Content -LiteralPath BUILD_REPORT.md -Value "`n- Phase $Phase : formatting, ESLint, TypeScript, Vitest, Rust tests and native development build PASS."
