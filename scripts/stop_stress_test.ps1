param([string]$RunDirectory)
$ErrorActionPreference='Stop'
$taskProject=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskBase=Join-Path $taskProject 'test-data\stress-48h'
if (-not $RunDirectory) { $RunDirectory=(Get-Content -LiteralPath (Join-Path $taskBase 'active.json') -Raw | ConvertFrom-Json).root }
$taskRun=[IO.Path]::GetFullPath($RunDirectory)
if (-not $taskRun.StartsWith($taskBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Out-of-scope run' }
if (-not (Test-Path -LiteralPath (Join-Path $taskRun 'manifest.json'))) { throw 'No stress manifest in this directory' }
Set-Content -LiteralPath (Join-Path $taskRun 'STOP') -Value 'User requested a clean stop' -Encoding UTF8
Write-Output 'Stop requested. The runner will finish or time out the current bounded workload cycle, close only its own test app and preserve its evidence. Use stress_test_status.ps1 to confirm STOPPED.'
