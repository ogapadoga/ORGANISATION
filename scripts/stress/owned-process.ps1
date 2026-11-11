param([Parameter(Mandatory=$true)][string]$RunDirectory,[ValidateSet('Inspect','StopNative')][string]$Action='Inspect')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$taskBase=Join-Path $taskRoot 'test-data\stress-48h'
$taskRun=[IO.Path]::GetFullPath($RunDirectory)
if (-not $taskRun.StartsWith($taskBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Out-of-scope stress directory' }
$taskManifest=Get-Content -LiteralPath (Join-Path $taskRun 'manifest.json') -Raw | ConvertFrom-Json
$taskStatus=Get-Content -LiteralPath (Join-Path $taskRun 'status.json') -Raw | ConvertFrom-Json
if ($taskManifest.root -ne $taskRun) { throw 'Manifest root mismatch' }
if (-not $taskStatus.appPid) { Write-Output '{"native":"not-running"}'; exit 0 }
$taskProcess=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$taskStatus.appPid)
if ($null -eq $taskProcess) { Write-Output '{"native":"already-exited"}'; exit 0 }
if ($taskStatus.appParentPid -and $taskProcess.ParentProcessId -ne $taskStatus.appParentPid) { throw 'Native parent process identity changed; refusing process action' }
if ($taskProcess.ExecutablePath -ne $taskManifest.binary -or $taskProcess.Name -ne 'organisation-stress.exe' -or $taskProcess.CreationDate.ToUniversalTime() -lt [DateTime]::Parse($taskManifest.startedAt).ToUniversalTime()) { throw 'Native PID identity changed; refusing process action' }
if ($Action -eq 'StopNative') { Stop-Process -Id $taskProcess.ProcessId -Force -ErrorAction Stop }
[pscustomobject]@{Native=$taskProcess.ProcessId;Path=$taskProcess.ExecutablePath;Action=$Action} | ConvertTo-Json -Compress
