$ErrorActionPreference = 'Stop'
$viewerRoot = Split-Path -Parent $PSScriptRoot
function Get-ViewerDefaultSnapshot {
    $viewerValues = [ordered]@{}
    foreach ($viewerExtension in @('.jpg', '.jpeg', '.png', '.webp')) {
        $viewerChoicePath = 'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\' + $viewerExtension + '\UserChoice'
        $viewerChoiceKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($viewerChoicePath)
        try {
            $viewerChoice = [ordered]@{}
            if ($null -ne $viewerChoiceKey) {
                foreach ($viewerValueName in ($viewerChoiceKey.GetValueNames() | Sort-Object)) { $viewerChoice[$viewerValueName] = $viewerChoiceKey.GetValue($viewerValueName) }
            }
            $viewerValues[$viewerExtension] = $viewerChoice
        } finally { if ($null -ne $viewerChoiceKey) { $viewerChoiceKey.Dispose() } }
    }
    return ($viewerValues | ConvertTo-Json -Compress -Depth 8)
}
$viewerBefore = Get-ViewerDefaultSnapshot
$viewerPackage = Get-Content -Raw -LiteralPath (Join-Path $viewerRoot 'package.json') | ConvertFrom-Json
$viewerVersioned = 'ORGANISATION V2 ' + $viewerPackage.version + '.exe'
$viewerExecutable = if (Test-Path -LiteralPath (Join-Path $viewerRoot $viewerVersioned) -PathType Leaf) { $viewerVersioned } else { 'ORGANISATION V2.exe' }
& (Join-Path $viewerRoot 'Register Image Viewer.ps1') -ExecutableName $viewerExecutable
$viewerAfter = Get-ViewerDefaultSnapshot
if ($viewerBefore -cne $viewerAfter) { throw 'Windows image default choices changed unexpectedly.' }
$viewerRegistryKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Classes\OrganisationV2.ImageViewer\shell\open\command')
try { $viewerActualCommand = $viewerRegistryKey.GetValue('') } finally { $viewerRegistryKey.Dispose() }
$viewerExpectedCommand = '"' + (Join-Path $viewerRoot $viewerExecutable) + '" --image-viewer "%1"'
if ($viewerActualCommand -cne $viewerExpectedCommand) { throw 'Viewer command did not register correctly.' }
foreach ($viewerExtension in @('.jpg', '.jpeg', '.png', '.webp')) {
    $viewerOpenWith = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Classes\' + $viewerExtension + '\OpenWithProgids')
    try { if ($viewerOpenWith.GetValueNames() -notcontains 'OrganisationV2.ImageViewer') { throw 'Open with registration is missing.' } } finally { $viewerOpenWith.Dispose() }
}
$viewerRecord = [ordered]@{ status = 'PASS'; command = $viewerActualCommand; extensions = @('.jpg', '.jpeg', '.png', '.webp'); windowsUserChoicePreserved = $true; requiresWindowsAlwaysSelection = $true; uiHelper = 'Not exercised: registration and preservation of Windows defaults were verified directly through registry values.' }
$viewerRecord | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $viewerRoot 'evidence/image-viewer/explorer-registration.json') -Encoding UTF8
$viewerRecord | ConvertTo-Json -Depth 5
