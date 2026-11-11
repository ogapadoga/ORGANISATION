param([Parameter(Mandatory=$true)][string]$BinaryPath)
$ErrorActionPreference='Stop'
$taskProject=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$taskBinary=[IO.Path]::GetFullPath($BinaryPath)
if (-not $taskBinary.StartsWith($taskProject+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Binary is outside the project' }
$taskItem=Get-Item -LiteralPath $taskBinary
if ($taskItem.VersionInfo.ProductName -ne 'ORGANISATION Stress Test') { throw 'Refusing to launch a regular production executable for stress testing' }
$taskStream=[IO.File]::OpenRead($taskBinary)
$taskAlgorithm=[Security.Cryptography.SHA256]::Create()
try { $taskHash=[BitConverter]::ToString($taskAlgorithm.ComputeHash($taskStream)).Replace('-','') } finally { $taskStream.Dispose(); $taskAlgorithm.Dispose() }
[pscustomobject]@{Product=$taskItem.VersionInfo.ProductName;SHA256=$taskHash;Bytes=$taskItem.Length} | ConvertTo-Json -Compress
