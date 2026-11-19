param([switch]$Desktop, [switch]$SkipLauncher)

$ErrorActionPreference = 'Stop'
if ($args | Where-Object { $_ -cnotin @('--', '--locked') }) {
    throw 'Use npm run tauri build for custom arguments. Use -SkipLauncher for a local release build.'
}
$workspace = Split-Path -Parent $PSScriptRoot
$artifacts = Join-Path $workspace 'artifacts'
$standard = Join-Path $workspace 'src-tauri/target'
$sideBySide = Join-Path $artifacts 'portable'
$exeName = 'organisation-v3.exe'
[void][IO.Directory]::CreateDirectory($artifacts)
$buildLock = [IO.File]::Open((Join-Path $artifacts '.release-build.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
Push-Location -LiteralPath $workspace
try {
    if ($env:CARGO_BUILD_TARGET -or $env:TAURI_CONFIG) {
        throw 'Clear CARGO_BUILD_TARGET and TAURI_CONFIG for the normal Windows desktop release.'
    }
    if ($env:CARGO_TARGET_DIR) {
        if (![IO.Path]::IsPathFullyQualified($env:CARGO_TARGET_DIR)) { throw 'Use an absolute CARGO_TARGET_DIR.' }
        $target = [IO.Path]::GetFullPath($env:CARGO_TARGET_DIR)
    } else {
        $standardExe = Join-Path $standard "release/$exeName"
        $running = Get-Process -Name 'organisation-v3' -ErrorAction SilentlyContinue |
            Where-Object Path -eq $standardExe
        $target = if ($running) { $sideBySide } else { $standard }
    }
    if (!$target.StartsWith($workspace + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Use a release target directory inside this checkout.'
    }
    $env:CARGO_TARGET_DIR = $target
    if (!$env:CARGO_BUILD_BUILD_DIR -and $target -ne $standard) { $env:CARGO_BUILD_BUILD_DIR = $standard }
    $cli = Join-Path $workspace 'node_modules/@tauri-apps/cli/tauri.js'
    $bundleArgs = @(if ($Desktop) { @('--bundles', 'nsis') } else { '--no-bundle' })
    & node $cli build @bundleArgs -- --locked
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    if ($SkipLauncher -or $target -notin @($standard, $sideBySide) -or
        $env:ORGANISATION_V3_ISOLATED_PROFILE -or $env:PERSONAL_LAUNCHER_SKIP -eq '1' -or
        $env:CI -in @('1', 'true')) { return }

    $version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
    $exe = Join-Path $target "release/$exeName"
    $installer = if ($Desktop) { Join-Path $target "release/bundle/nsis/ORGANISATION V3_${version}_x64-setup.exe" }
    & (Join-Path $PSScriptRoot 'publish-release.ps1') -Executable $exe -Version $version -Installer $installer
} finally {
    Pop-Location
    $buildLock.Dispose()
}
