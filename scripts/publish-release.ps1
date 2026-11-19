param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Version,
    [string]$Installer
)

$ErrorActionPreference = 'Stop'
if ($env:PERSONAL_LAUNCHER_SKIP -eq '1' -or $env:CI -in @('1', 'true')) { return }
$executable = (Resolve-Path -LiteralPath $Executable).Path
$hash = (Get-FileHash -LiteralPath $executable).Hash
$identity = & $executable --build-identity | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $identity.application -ne 'ORGANISATION V3' -or
    $identity.version -ne $Version -or $identity.profile -ne 'release' -or
    $identity.edition -ne 'desktop' -or !$identity.isolatedProfileSupport) {
    throw 'The finished executable does not identify itself as the expected Windows desktop release.'
}
if ($Installer) { $Installer = (Resolve-Path -LiteralPath $Installer).Path }
$collector = 'C:\personal-launcher\Publish-Release.ps1'
if (!(Test-Path -LiteralPath $collector -PathType Leaf)) {
    $collector = Join-Path $env:USERPROFILE 'personal-launcher/Publish-Release.ps1'
}
$handoff = [DateTimeOffset]::UtcNow.ToString('o')
$publishArgs = @('-App', 'ORGANISATION V3', '-Source', $executable, '-Sha256', $hash, '-HandoffUtc', $handoff)
if ($Installer) { $publishArgs += @('-Installer', $Installer) }
& pwsh -NoProfile -File $collector @publishArgs
# The collector already prints its hash-pinned retry on a temporary deferral.
if ($LASTEXITCODE -notin @(0, 75)) {
    Write-Warning 'Build succeeded; Personal Launcher update pending.'
    $command = 'pwsh -NoProfile -File "{0}" -App "ORGANISATION V3" -Source "{1}" -Sha256 {2} -HandoffUtc "{3}"' -f $collector, $executable, $hash, $handoff
    if ($Installer) { $command += ' -Installer "{0}"' -f $Installer }
    Write-Host "Retry: $command"
}
