$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $workspace
try {
    $commit = git rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'A local source commit is required.' }
    $changes = @(git status --porcelain --untracked-files=all)
    if ($LASTEXITCODE -ne 0 -or $changes.Count) { throw 'Commit candidate inputs before building.' }

    $package = Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json
    $version = $package.version
    $candidate = Join-Path $workspace ('artifacts\stabilization\' + $commit.Substring(0, 12))
    New-Item -ItemType Directory -Path $candidate | Out-Null
    $standard = Join-Path $workspace 'src-tauri\target'
    $standardExe = Join-Path $standard 'release\organisation-v3.exe'
    $running = Get-Process -Name 'organisation-v3' -ErrorAction SilentlyContinue |
        Where-Object Path -eq $standardExe
    $env:CARGO_TARGET_DIR = if ($running) { Join-Path $workspace 'artifacts\portable' } else { $standard }
    foreach ($variable in @('TAURI_CONFIG',
            'ORGANISATION_V3_ISOLATED_PROFILE')) {
        Remove-Item -LiteralPath ('Env:' + $variable) -ErrorAction SilentlyContinue
    }
    npm run build:desktop -- -SkipLauncher > (Join-Path $candidate 'build.log') 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Desktop packaging failed. Read $candidate\build.log." }
    if ((git rev-parse HEAD) -ne $commit -or @(git status --porcelain --untracked-files=all).Count) {
        throw 'The source checkout changed during packaging.'
    }

    $binary = Join-Path $env:CARGO_TARGET_DIR 'release\organisation-v3.exe'
    $installer = Join-Path $env:CARGO_TARGET_DIR ("release\bundle\nsis\ORGANISATION V3_${version}_x64-setup.exe")
    $exe = Join-Path $candidate "ORGANISATION V3 $version RC.exe"
    $setup = Join-Path $candidate "ORGANISATION V3 $version RC Setup.exe"
    Copy-Item -LiteralPath $binary -Destination $exe
    Copy-Item -LiteralPath $installer -Destination $setup
    $identity = & $exe --build-identity | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $identity.version -ne $version -or $identity.profile -ne 'release' -or
        $identity.edition -ne 'desktop' -or -not $identity.isolatedProfileSupport) {
        throw 'Unexpected candidate build identity.'
    }

    $buildDir = if ($env:CARGO_BUILD_BUILD_DIR) { $env:CARGO_BUILD_BUILD_DIR } else { $standard }
    $manifest = Get-ChildItem -Path (Join-Path $buildDir 'release\build\organisation-v3-*\out\build-inputs.sha256') |
        Where-Object { (Get-FileHash -LiteralPath $_.FullName).Hash -eq $identity.sourceFingerprint } |
        Select-Object -First 1
    if (-not $manifest) { throw 'Build input manifest does not match the executable.' }
    $tracked = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    git -c core.quotePath=false ls-files | ForEach-Object { [void]$tracked.Add($_) }
    foreach ($line in Get-Content -LiteralPath $manifest.FullName -Encoding utf8) {
        $path, $expected = $line -split "`t", 2
        if (-not ($path.StartsWith('dist/') -or $tracked.Contains($path))) {
            throw "Untracked build input $path"
        }
        if ((Get-FileHash -LiteralPath $path).Hash -ne $expected) { throw "Changed build input $path" }
    }
    Copy-Item -LiteralPath $manifest.FullName -Destination (Join-Path $candidate 'build-inputs.sha256')
    $receipt = [ordered]@{
        status = 'packaged'
        sourceCommit = $commit
        sourceChangesOutsideCommit = @()
        identity = $identity
        artifacts = @($exe, $setup) | ForEach-Object {
            [ordered]@{ path = $_; sha256 = (Get-FileHash -LiteralPath $_).Hash; bytes = (Get-Item -LiteralPath $_).Length }
        }
    }
    $receipt | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $candidate 'candidate.json') -Encoding utf8
    & (Join-Path $PSScriptRoot 'publish-release.ps1') -Executable $exe -Version $version -Installer $setup
    $receipt | ConvertTo-Json -Depth 8
} finally {
    Pop-Location
}
