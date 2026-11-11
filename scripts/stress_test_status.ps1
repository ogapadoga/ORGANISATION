param([string]$RunDirectory)
$ErrorActionPreference='Stop'
$taskBase=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\test-data\stress-48h'))
if (-not $RunDirectory) { $RunDirectory=(Get-Content -LiteralPath (Join-Path $taskBase 'active.json') -Raw | ConvertFrom-Json).root }
$taskRun=[IO.Path]::GetFullPath($RunDirectory)
if (-not $taskRun.StartsWith($taskBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Out-of-scope run' }
$taskState=Get-Content -LiteralPath (Join-Path $taskRun 'status.json') -Raw | ConvertFrom-Json
$taskState | Add-Member -NotePropertyName heartbeatAgeSeconds -NotePropertyValue ([math]::Round(([DateTime]::UtcNow-[DateTime]::Parse($taskState.updatedAt).ToUniversalTime()).TotalSeconds,1)) -Force
$taskState | ConvertTo-Json -Depth 8
