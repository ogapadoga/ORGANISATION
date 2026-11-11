$ErrorActionPreference = 'Stop'
$cleanupRoot = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).ProviderPath.TrimEnd('\')
if ($cleanupRoot -ine 'C:\Codex\ORGANISATION-V2') { throw 'Unexpected cleanup workspace.' }
$cleanupCurrent = [version](Get-Content -LiteralPath (Join-Path $cleanupRoot 'package.json') -Raw | ConvertFrom-Json).version
if ($cleanupCurrent -ne [version]'0.3.30') { throw 'Review cleanup for the new release first.' }
$cleanupCandidates = [System.Collections.Generic.List[object]]::new()
function Assert-CleanupPath([string]$path) {
    $item = Get-Item -LiteralPath $path -Force
    $absolute = (Resolve-Path -LiteralPath $item.FullName).ProviderPath
    if ($item.PSIsContainer -or $item.Extension -ine '.exe' -or -not $absolute.StartsWith($cleanupRoot + '\', [System.StringComparison]::OrdinalIgnoreCase)) { throw "Refuse non-release target: $path" }
    $ancestor = $item
    while ($null -ne $ancestor) {
        if ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Refuse redirected target: $path" }
        if ($ancestor.FullName -ieq $cleanupRoot) { break }
        $ancestor = if ($ancestor -is [IO.FileInfo]) { $ancestor.Directory } else { $ancestor.Parent }
    }
    if ($null -eq $ancestor) { throw "Target is outside the workspace: $path" }
    return $item
}
function Add-OldRelease([IO.FileInfo]$item, [string]$category, [string]$namedVersion = '') {
    $item = Assert-CleanupPath $item.FullName
    if ($item.VersionInfo.ProductName -ne 'ORGANISATION V2') { throw "Unrecognized executable: $($item.FullName)" }
    $version = [version]$item.VersionInfo.ProductVersion
    if ($namedVersion -and $version -ne [version]$namedVersion) { throw "Release name/metadata mismatch: $($item.Name)" }
    if ($version -ge $cleanupCurrent) { return }
    $cleanupCandidates.Add([pscustomobject]@{path=$item.FullName; version=$version.ToString(); category=$category; bytes=$item.Length; sha256=(Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash; status='planned'})
}
foreach ($item in (Get-ChildItem -LiteralPath $cleanupRoot -File)) {
    if ($item.Name -match '^ORGANISATION V2 (\d+\.\d+\.\d+)\.exe$') { Add-OldRelease $item 'old application' $Matches[1] }
}
foreach ($item in (Get-ChildItem -LiteralPath (Join-Path $cleanupRoot 'src-tauri\target\release\bundle\nsis') -File)) {
    if ($item.Name -match '^ORGANISATION V2_(\d+\.\d+\.\d+)_x64-setup\.exe$') { Add-OldRelease $item 'old installer' $Matches[1] }
}
foreach ($relative in @(
    'artifacts\screen-previews-2026-11-06\ORGANISATION V2.exe',
    'artifacts\progressive-thumbnails-2026-11-06\ORGANISATION V2.exe',
    'evidence\image-viewer\progressive-previews\verification.exe',
    'evidence\image-viewer\screen-previews-2026-11-06\verification.exe',
    'evidence\image-viewer\screen-previews-2026-11-06\verification-fast.exe',
    'evidence\image-viewer\screen-previews-2026-11-06\baseline.exe',
    'evidence\cpu\organisation-v2-baseline.exe'
)) {
    $path = Join-Path $cleanupRoot $relative
    if (Test-Path -LiteralPath $path) { Add-OldRelease (Get-Item -LiteralPath $path) 'old benchmark build' }
}
$delivery = Get-Content -LiteralPath (Join-Path $cleanupRoot 'evidence\verification\typography-delivery.json') -Raw | ConvertFrom-Json
$preserved = @($delivery.artifacts | ForEach-Object {
    $item = Assert-CleanupPath $_.path
    $sha = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
    if ($sha -ne $_.sha256) { throw "Current release changed: $($item.Name)" }
    [pscustomobject]@{path=$item.FullName;sha256=$sha}
})
$verification = Assert-CleanupPath (Join-Path $cleanupRoot 'evidence\verification\organisation-v2-verification.exe')
if ([version]$verification.VersionInfo.ProductVersion -ne $cleanupCurrent) { throw 'Current verification build is missing.' }
$running = @(Get-CimInstance Win32_Process | Where-Object ExecutablePath | ForEach-Object ExecutablePath)
$reportPath = Join-Path $cleanupRoot 'evidence\verification\typography-old-release-cleanup.json'
$report = [ordered]@{version=$cleanupCurrent.ToString();method='Windows Recycle Bin';scope=$cleanupRoot;status='RUNNING';preserved=$preserved;files=$cleanupCandidates;recycledFiles=0;recycledBytes=0;errors=@()}
function Save-CleanupReport { $report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $reportPath -Encoding UTF8 }
Save-CleanupReport
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace OrganisationV2Cleanup {
    public static class Recycle {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct FileOperation {
            public IntPtr hwnd;
            public uint function;
            [MarshalAs(UnmanagedType.LPWStr)] public string from;
            [MarshalAs(UnmanagedType.LPWStr)] public string to;
            public ushort flags;
            [MarshalAs(UnmanagedType.Bool)] public bool aborted;
            public IntPtr mappings;
            [MarshalAs(UnmanagedType.LPWStr)] public string title;
        }
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SHFileOperation(ref FileOperation operation);
        public static void File(string path) {
            var operation = new FileOperation {function=3, from=path+"\0\0", flags=0x0004|0x0010|0x0040|0x0400};
            int result=SHFileOperation(ref operation);
            if(result!=0 || operation.aborted) throw new InvalidOperationException("Recycle failed: "+result);
        }
    }
}
'@
foreach ($candidate in $cleanupCandidates) {
    try {
        $item = Assert-CleanupPath $candidate.path
        if ($running -contains $item.FullName) { $candidate.status='skipped-running'; continue }
        if ((Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash -ne $candidate.sha256) { throw 'File changed after review.' }
        [OrganisationV2Cleanup.Recycle]::File($item.FullName)
        if (Test-Path -LiteralPath $item.FullName) { throw 'File still exists after recycling.' }
        $candidate.status='recycled'
        $report.recycledFiles++
        $report.recycledBytes += $candidate.bytes
    } catch {
        $candidate.status='error'
        $report.errors += "$($candidate.path): $_"
    }
    Save-CleanupReport
}
foreach ($current in $preserved) {
    if ((Get-FileHash -LiteralPath $current.path -Algorithm SHA256).Hash -ne $current.sha256) { throw 'Current release hash changed during cleanup.' }
}
foreach ($launcher in @('Launch ORGANISATION V2.cmd','Open Image Viewer.cmd')) {
    if ((Get-Content -LiteralPath (Join-Path $cleanupRoot $launcher) -Raw) -notlike '*ORGANISATION V2 0.3.30.exe*') { throw "Unexpected launcher target: $launcher" }
}
$report.status = if ($report.errors.Count -or @($cleanupCandidates | Where-Object status -ne 'recycled').Count) { 'PARTIAL' } else { 'PASS' }
Save-CleanupReport
[pscustomobject]@{status=$report.status;recycledFiles=$report.recycledFiles;recycledMB=[math]::Round($report.recycledBytes/1MB,1);errors=$report.errors;remainingExe=@(Get-ChildItem -LiteralPath $cleanupRoot -File -Filter '*.exe' | ForEach-Object Name);report=$reportPath} | ConvertTo-Json -Depth 4
