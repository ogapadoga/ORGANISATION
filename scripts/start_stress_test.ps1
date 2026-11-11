param([ValidateRange(0.01,48)][double]$Hours=48,[ValidateRange(0,3600)][int]$PilotSeconds=0,[switch]$SkipBuild,[string]$ResumeRun)
$ErrorActionPreference='Stop'
$taskProject=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskBase=Join-Path $taskProject 'test-data\stress-48h'
New-Item -ItemType Directory -Path $taskBase -Force | Out-Null
$taskNode=(Get-Command node.exe -ErrorAction Stop).Source
if (-not $SkipBuild) {
  Push-Location $taskProject
  try {
    $env:CARGO_INCREMENTAL='0'; $env:CARGO_NET_OFFLINE='true'
    & npm.cmd run check
    if ($LASTEXITCODE -ne 0) { throw 'Frontend verification failed' }
    & cargo.exe test --manifest-path src-tauri/Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw 'Rust verification failed' }
    & npm.cmd run tauri -- build --no-bundle --features stress-test --config src-tauri/tauri.stress.conf.json
    if ($LASTEXITCODE -ne 0) { throw 'Optimized isolated stress build failed' }
    $taskBinDir=Join-Path $taskProject 'quality-reports\stress-48h\stress-bin'
    New-Item -ItemType Directory -Path $taskBinDir -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $taskProject 'src-tauri\target\release\organisation.exe') -Destination (Join-Path $taskBinDir 'organisation-stress.exe') -Force
  } finally { Pop-Location }
}
$taskBinary=Join-Path $taskProject 'quality-reports\stress-48h\stress-bin\organisation-stress.exe'
if ((Get-Item -LiteralPath $taskBinary).VersionInfo.ProductName -ne 'ORGANISATION Stress Test') { throw 'Refusing a normal app build; build the isolated stress edition first' }
if (Test-Path -LiteralPath (Join-Path $taskBase 'controller.lock')) { throw 'A controller lock exists. Inspect status and stop the existing run before starting another.' }
$taskSeconds=if ($PilotSeconds -gt 0) {$PilotSeconds} else {[int][math]::Round($Hours*3600)}
if ($taskSeconds -lt 30) { throw 'A pilot needs at least 30 seconds' }
$taskRun=if ($ResumeRun) {[IO.Path]::GetFullPath($ResumeRun)} else {Join-Path $taskBase ('run-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ'))}
if (-not $taskRun.StartsWith($taskBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Run directory escapes the isolated workspace' }
if (-not $ResumeRun -and (Test-Path -LiteralPath $taskRun)) { throw 'Run directory exists; refusing overwrite' }
New-Item -ItemType Directory -Path $taskRun -Force | Out-Null
if ($ResumeRun) { $taskStop=Join-Path $taskRun 'STOP'; if (Test-Path -LiteralPath $taskStop) { Remove-Item -LiteralPath $taskStop } }
$taskArguments=@(('"'+(Join-Path $taskProject 'scripts\stress\supervise.mjs')+'"'),'--run-dir',('"'+$taskRun+'"'),'--seconds',[string]$taskSeconds)
if ($ResumeRun) { $taskArguments+='--resume' }
$taskChild=Start-Process -FilePath $taskNode -ArgumentList $taskArguments -WorkingDirectory $taskProject -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskRun 'supervisor.stdout.log') -RedirectStandardError (Join-Path $taskRun 'supervisor.stderr.log')
$taskPointer=@{root=$taskRun;supervisorPid=$taskChild.Id;startedAt=[DateTime]::UtcNow.ToString('o')}
$taskPointer | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskBase 'active.json') -Encoding UTF8
$taskPointer | ConvertTo-Json
