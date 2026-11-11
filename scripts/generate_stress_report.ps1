param([string]$RunDirectory)
$ErrorActionPreference='Stop'
$taskProject=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskBase=Join-Path $taskProject 'test-data\stress-48h'
if (-not $RunDirectory) { $RunDirectory=(Get-Content -LiteralPath (Join-Path $taskBase 'active.json') -Raw | ConvertFrom-Json).root }
$taskRun=[IO.Path]::GetFullPath($RunDirectory)
if (-not $taskRun.StartsWith($taskBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Out-of-scope run' }
& node.exe (Join-Path $taskProject 'scripts\stress\report.mjs') $taskRun
if ($LASTEXITCODE -ne 0) { throw 'Report generation failed' }
Write-Output (Join-Path $taskRun 'REPORT.md')
