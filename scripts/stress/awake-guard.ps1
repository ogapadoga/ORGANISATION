param([Parameter(Mandatory=$true)][string]$RunDirectory)
$ErrorActionPreference='Stop'
$taskProject=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$taskBase=Join-Path $taskProject 'test-data\stress-48h'
$taskRun=[IO.Path]::GetFullPath($RunDirectory)
if (-not $taskRun.StartsWith($taskBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Power guard requires an isolated stress run' }
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class OrgStressPower { [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags); }'
$taskPowerStatus=Join-Path $taskRun 'awake-guard.json'
try {
  $taskReady=$false
  for ($taskAttempt=0;$taskAttempt -lt 30;$taskAttempt++) { if (Test-Path -LiteralPath (Join-Path $taskRun 'status.json')) { $taskReady=$true; break }; Start-Sleep -Seconds 1 }
  if (-not $taskReady) { throw 'Controller did not publish its status' }
  $taskManifest=Get-Content -LiteralPath (Join-Path $taskRun 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($taskManifest.root -ne $taskRun -or $taskManifest.applicationIdentity -ne 'com.local.organisation.stresstest') { throw 'Power guard manifest mismatch' }
  if ([OrgStressPower]::SetThreadExecutionState([uint32]2147483649) -eq 0) { throw 'Windows refused the temporary system-awake request' }
  do {
    $taskState=Get-Content -LiteralPath (Join-Path $taskRun 'status.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $taskFresh=([DateTime]::UtcNow-[DateTime]::Parse($taskState.updatedAt).ToUniversalTime()).TotalSeconds -lt 180
    $taskRunning=$taskState.status -in @('STARTING','RUNNING') -and $taskFresh
    @{pid=$PID;updatedAt=[DateTime]::UtcNow.ToString('o');systemAwake=$taskRunning;displayRequired=$false;permanentPowerPlanChanged=$false} | ConvertTo-Json | Set-Content -LiteralPath $taskPowerStatus -Encoding UTF8
    if ($taskRunning) { Start-Sleep -Seconds 10 }
  } while ($taskRunning)
} finally {
  [void][OrgStressPower]::SetThreadExecutionState([uint32]2147483648)
  @{pid=$PID;updatedAt=[DateTime]::UtcNow.ToString('o');systemAwake=$false;released=$true;permanentPowerPlanChanged=$false} | ConvertTo-Json | Set-Content -LiteralPath $taskPowerStatus -Encoding UTF8
}
