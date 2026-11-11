param([string]$ImagePath, [ValidateSet('bitmap','png','text')][string]$Mode='bitmap', [string]$Text='clipboard text')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
if($Mode -eq 'text') {
    [System.Windows.Forms.Clipboard]::SetText($Text)
} elseif($Mode -eq 'png') {
    $bytes=[IO.File]::ReadAllBytes($ImagePath)
    $stream=[IO.MemoryStream]::new($bytes)
    $data=[System.Windows.Forms.DataObject]::new()
    $data.SetData('PNG',$false,$stream)
    [System.Windows.Forms.Clipboard]::SetDataObject($data,$true)
    $stream.Dispose()
} else {
    $image=[Drawing.Image]::FromFile($ImagePath)
    try {[System.Windows.Forms.Clipboard]::SetImage($image)} finally {$image.Dispose()}
}
Write-Output ([System.Windows.Forms.Clipboard]::GetDataObject().GetFormats() -join ', ')
