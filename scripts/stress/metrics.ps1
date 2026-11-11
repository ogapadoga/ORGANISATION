param([Parameter(Mandatory=$true)][int]$TestProcessId)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'metrics-process.ps1')
$taskTimer=[Diagnostics.Stopwatch]::StartNew()
$taskStages=@{}
[Console]::Error.WriteLine('sampler process-lifetime-v2: process discovery')
$taskAll=@(Get-CimInstance Win32_Process -OperationTimeoutSec 3 | Select-Object ProcessId,ParentProcessId,Name,CreationDate,ReadTransferCount,WriteTransferCount)
$taskStages.ProcessDiscoveryMs=$taskTimer.ElapsedMilliseconds
[Console]::Error.WriteLine('sampler process-lifetime-v2: process snapshot')
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class OrgStressGui { [DllImport("user32.dll")] public static extern uint GetGuiResources(IntPtr process,uint flags); }'
$taskIds=[Collections.Generic.HashSet[int]]::new()
[void]$taskIds.Add($TestProcessId)
do {
  $taskAdded=0
  foreach($taskIdentity in $taskAll){if($taskIds.Contains([int]$taskIdentity.ParentProcessId) -and $taskIds.Add([int]$taskIdentity.ProcessId)){$taskAdded++}}
} while($taskAdded -gt 0)
$taskRows=@();$taskSkipped=@()
foreach($taskIdentity in $taskAll){
  if(-not $taskIds.Contains([int]$taskIdentity.ProcessId)){continue}
  $taskProcess=Get-Process -Id $taskIdentity.ProcessId -ErrorAction SilentlyContinue
  if($null -eq $taskProcess){$taskSkipped += [pscustomobject]@{Pid=[int]$taskIdentity.ProcessId;Reason='process-no-longer-present'};continue}
  try {
    $taskRead=Read-OrgStressProcessRow -Identity $taskIdentity -Process $taskProcess
    if($null -ne $taskRead.Row){$taskRows += $taskRead.Row}
    else {$taskSkipped += $taskRead.Unavailable}
  } finally {if($taskProcess -is [Diagnostics.Process]){$taskProcess.Dispose()}}
}
$taskStages.ProcessSnapshotMs=$taskTimer.ElapsedMilliseconds-$taskStages.ProcessDiscoveryMs
$taskGpu=@{Available=$false;Engines=@();Memory=@();Thermal='Not exposed by this runner'}
$taskGpuStarted=$taskTimer.ElapsedMilliseconds
[Console]::Error.WriteLine('sampler process-lifetime-v2: graphics counters')
try {
  $taskEngines=@(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -OperationTimeoutSec 3 -ErrorAction Stop | Where-Object {$_.Name -match 'pid_(\d+)_' -and $taskIds.Contains([int]$Matches[1])} | Select-Object Name,UtilizationPercentage)
  $taskMemory=@(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -OperationTimeoutSec 3 -ErrorAction Stop | Where-Object {$_.Name -match 'pid_(\d+)_' -and $taskIds.Contains([int]$Matches[1])} | Select-Object Name,DedicatedUsage,SharedUsage,TotalCommitted)
  $taskGpu=@{Available=$true;Engines=$taskEngines;Memory=$taskMemory;Thermal='Not exposed by this runner'}
} catch {$taskGpu.Reason=$_.Exception.Message}
$taskStages.GraphicsMs=$taskTimer.ElapsedMilliseconds-$taskGpuStarted
$taskRootAvailable=@($taskRows|Where-Object {$_.Pid -eq $TestProcessId}).Count -eq 1
if(-not $taskRootAvailable -and @($taskSkipped|Where-Object {$_.Pid -eq $TestProcessId}).Count -eq 0){$taskSkipped += [pscustomobject]@{Pid=$TestProcessId;Reason='root-no-longer-present'}}
[Console]::Error.WriteLine('sampler process-lifetime-v2: completed')
[pscustomobject]@{SamplerVersion='process-lifetime-v2';RootAvailable=$taskRootAvailable;SampleComplete=($taskRootAvailable -and $taskSkipped.Count -eq 0);SkippedProcesses=$taskSkipped;TimingMs=$taskStages;DurationMs=$taskTimer.ElapsedMilliseconds;Processes=$taskRows;WorkingBytes=($taskRows|Measure-Object WorkingBytes -Sum).Sum;PrivateBytes=($taskRows|Measure-Object PrivateBytes -Sum).Sum;Handles=($taskRows|Measure-Object Handles -Sum).Sum;Gpu=$taskGpu;FreeBytes=(Get-PSDrive -Name C).Free}|ConvertTo-Json -Depth 5 -Compress
