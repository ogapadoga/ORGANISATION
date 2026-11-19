param(
    [ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9-]*$')]
    [string]$ProfileName = 'smoke'
)

$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $workspace 'src-tauri\target\release\organisation-v3.exe'
$sideBySideExe = Join-Path $workspace 'artifacts\portable\release\organisation-v3.exe'
if ((Test-Path -LiteralPath $sideBySideExe -PathType Leaf) -and
    ((-not (Test-Path -LiteralPath $exe -PathType Leaf)) -or
     ([IO.File]::GetLastWriteTimeUtc($sideBySideExe) -gt [IO.File]::GetLastWriteTimeUtc($exe)))) {
    $exe = $sideBySideExe
}
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw 'Build the V3 executable first with npm run build:portable.'
}

$identity = 'com.local.organisation.v3'
$profiles = Join-Path $workspace 'test-data'
$run = Join-Path $profiles $ProfileName
$profileRoot = Join-Path $run $identity
foreach ($directory in @($workspace, $profiles, $run, $profileRoot)) {
    $item = Get-Item -LiteralPath $directory -Force -ErrorAction SilentlyContinue
    if ($item) {
        if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Expected a local directory at $directory."
        }
    } else {
        New-Item -ItemType Directory -Path $directory | Out-Null
        if ($directory -eq $profileRoot) {
            $marker = Join-Path $profileRoot '.v3-isolation.json'
            [IO.File]::WriteAllText($marker, '{"applicationIdentity":"com.local.organisation.v3","disposable":true}')
        }
    }
}

$start = @{
    FilePath = $exe
    WorkingDirectory = $workspace
}
# The executable checks the profile marker and workspace boundary before opening storage.
$prior = @{}
foreach ($variable in Get-ChildItem Env:) {
    if ($variable.Name -match '^(ORGANISATION_|WEBVIEW2_)') {
        $prior[$variable.Name] = $variable.Value
        Remove-Item -LiteralPath ('Env:' + $variable.Name)
    }
}
try {
    $env:ORGANISATION_V3_ISOLATED_PROFILE = $profileRoot
    Start-Process @start
} finally {
    Remove-Item -LiteralPath Env:ORGANISATION_V3_ISOLATED_PROFILE
    foreach ($key in $prior.Keys) {
        Set-Item -LiteralPath ('Env:' + $key) -Value $prior[$key]
    }
}
