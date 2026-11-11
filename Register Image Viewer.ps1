param([string]$ExecutableName)
$ErrorActionPreference = 'Stop'
if ($ExecutableName) {
    if ($ExecutableName -notmatch '^ORGANISATION V3(?: \d+\.\d+\.\d+)?\.exe$') { throw 'Use an ORGANISATION V3 executable filename.' }
    $viewerExe = Join-Path $PSScriptRoot $ExecutableName
} else {
    $viewerExe = Join-Path $PSScriptRoot 'src-tauri\target\release\organisation-v3.exe'
}
if (-not (Test-Path -LiteralPath $viewerExe -PathType Leaf)) { throw 'Build V3 before registering its Image Viewer.' }
$viewerExe = (Resolve-Path -LiteralPath $viewerExe).Path
$viewerCommand = '"' + $viewerExe + '" --image-viewer "%1"'
$viewerProgId = 'OrganisationV3.ImageViewer'
$viewerName = 'ORGANISATION V3 Image Viewer'
function Set-ViewerRegistryValue([string]$Path, [string]$Name, [object]$Value, [Microsoft.Win32.RegistryValueKind]$Kind = [Microsoft.Win32.RegistryValueKind]::String) {
    $viewerKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($Path)
    try { $viewerKey.SetValue($Name, $Value, $Kind) } finally { $viewerKey.Dispose() }
}
$viewerClass = 'Software\Classes\' + $viewerProgId
Set-ViewerRegistryValue $viewerClass '' $viewerName
Set-ViewerRegistryValue ($viewerClass + '\DefaultIcon') '' ('"' + $viewerExe + '",0')
Set-ViewerRegistryValue ($viewerClass + '\shell\open\command') '' $viewerCommand
Set-ViewerRegistryValue ($viewerClass + '\Application') 'ApplicationName' $viewerName
$viewerApplication = 'Software\Classes\Applications\' + [IO.Path]::GetFileName($viewerExe)
Set-ViewerRegistryValue $viewerApplication 'FriendlyAppName' $viewerName
Set-ViewerRegistryValue ($viewerApplication + '\shell\open\command') '' $viewerCommand
$viewerCapabilities = 'Software\ORGANISATION V3\ImageViewer\Capabilities'
Set-ViewerRegistryValue $viewerCapabilities 'ApplicationName' $viewerName
Set-ViewerRegistryValue $viewerCapabilities 'ApplicationDescription' 'Browse local image folders and view pictures on a black fullscreen background.'
foreach ($viewerExtension in @('.jpg', '.jpeg', '.png', '.webp')) {
    Set-ViewerRegistryValue ($viewerApplication + '\SupportedTypes') $viewerExtension ''
    Set-ViewerRegistryValue ('Software\Classes\' + $viewerExtension + '\OpenWithProgids') $viewerProgId ([byte[]]@()) ([Microsoft.Win32.RegistryValueKind]::None)
    Set-ViewerRegistryValue ($viewerCapabilities + '\FileAssociations') $viewerExtension $viewerProgId
}
Set-ViewerRegistryValue 'Software\RegisteredApplications' $viewerName $viewerCapabilities
if (-not ('OrganisationV3.ShellNotification' -as [type])) {
    Add-Type -TypeDefinition 'namespace OrganisationV3 { public static class ShellNotification { [System.Runtime.InteropServices.DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, uint flags, System.IntPtr item1, System.IntPtr item2); } }'
}
[OrganisationV3.ShellNotification]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
Write-Output 'Registered ORGANISATION V3 Image Viewer for JPG, JPEG, PNG and WebP.'
Write-Output 'In Explorer: right-click a JPG, Open with, Choose another app, select ORGANISATION V3 Image Viewer, then Always.'
