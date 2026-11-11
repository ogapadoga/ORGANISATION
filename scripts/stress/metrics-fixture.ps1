param([Parameter(Mandatory=$true)][string]$SamplerPath,[ValidateSet('MissingHandle','Exited','ReusedIdentity')][string]$Scenario='MissingHandle')
$ErrorActionPreference='Stop'
$taskFixtureStarted=[datetime]::UtcNow
function Get-CimInstance {
  [CmdletBinding()]param([string]$ClassName,[uint32]$OperationTimeoutSec)
  if($ClassName -like 'Win32_PerfFormattedData_*'){return @()}
  return [pscustomobject]@{ProcessId=424242;ParentProcessId=0;Name='owned-fixture';CreationDate=$taskFixtureStarted;ReadTransferCount=0;WriteTransferCount=0}
}
function Get-Process {
  [CmdletBinding()]param([int]$Id)
  return [pscustomobject]@{Id=$Id;HasExited=($Scenario -eq 'Exited');StartTime=$(if($Scenario -eq 'ReusedIdentity'){$taskFixtureStarted.AddSeconds(1)}else{$taskFixtureStarted});Handle=$null;WorkingSet64=100;PrivateMemorySize64=100;HandleCount=1;Threads=@();CPU=0}
}
& $SamplerPath -TestProcessId 424242
