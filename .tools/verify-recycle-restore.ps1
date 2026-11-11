param([Parameter(Mandatory=$true)][string]$OriginalPath)
$ErrorActionPreference='Stop'
function Get-ViewerFixtureHash([string]$Path) {
    $fixtureHasher=[Security.Cryptography.SHA256]::Create()
    $fixtureStream=[IO.File]::OpenRead($Path)
    try { return [BitConverter]::ToString($fixtureHasher.ComputeHash($fixtureStream)).Replace('-','') }
    finally { $fixtureStream.Dispose();$fixtureHasher.Dispose() }
}
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$recycleExpectedRoot=[IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $PSScriptRoot) 'test-data\viewer-delete'))+'\'
$recycleOriginal=[IO.Path]::GetFullPath($OriginalPath)
if (-not $recycleOriginal.StartsWith($recycleExpectedRoot,[StringComparison]::OrdinalIgnoreCase)) { throw 'Only this test run disposable viewer-delete fixtures may be restored.' }
if (Test-Path -LiteralPath $recycleOriginal) { throw 'Fixture already exists; refusing to restore over any file.' }
$recycleFileName=[IO.Path]::GetFileName($recycleOriginal)
$recycleStem=[IO.Path]::GetFileNameWithoutExtension($recycleOriginal)
$recycleFolder=[IO.Path]::GetDirectoryName($recycleOriginal)
$recycleShell=New-Object -ComObject Shell.Application
$recycleMatches=@($recycleShell.Namespace(10).Items() | Where-Object { ($_.Name -eq $recycleFileName -or $_.Name -eq $recycleStem) -and $_.ExtendedProperty('System.Recycle.DeletedFrom') -ieq $recycleFolder })
if ($recycleMatches.Count -ne 1) { throw ('Expected one exact disposable fixture in Windows Recycle Bin; found '+$recycleMatches.Count) }
$recycleItem=$recycleMatches[0]
$recycleHash=Get-ViewerFixtureHash $recycleItem.Path
$recycleItem.InvokeVerb('undelete')
for($recycleAttempt=0;$recycleAttempt -lt 100 -and -not (Test-Path -LiteralPath $recycleOriginal);$recycleAttempt++){Start-Sleep -Milliseconds 100}
if (-not (Test-Path -LiteralPath $recycleOriginal)) { throw 'Windows did not restore the disposable fixture.' }
$recycleRestoredHash=Get-ViewerFixtureHash $recycleOriginal
if ($recycleRestoredHash -cne $recycleHash) { throw 'Restored fixture content differs from its Recycle Bin content.' }
[PSCustomObject]@{status='PASS';original=$recycleOriginal;foundInRecycleBin=$true;restored=$true;sha256=$recycleHash} | ConvertTo-Json -Compress
