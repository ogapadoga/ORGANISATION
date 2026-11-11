function Read-OrgStressProcessRow {
  param([Parameter(Mandatory=$true)]$Identity, [Parameter(Mandatory=$true)]$Process)
  $taskUnavailable = { param($reason) [pscustomobject]@{Row=$null;Unavailable=[pscustomobject]@{Pid=[int]$Identity.ProcessId;Reason=$reason}} }
  try {
    if ($Process.HasExited) { return (& $taskUnavailable 'process-exited') }
    $taskStarted=$Process.StartTime.ToUniversalTime()
    if ($Identity.CreationDate -and [math]::Abs(($taskStarted-([datetime]$Identity.CreationDate).ToUniversalTime()).TotalMilliseconds) -gt 1) {
      return (& $taskUnavailable 'process-identity-changed')
    }
    $taskHandle=$Process.Handle
    if ($null -eq $taskHandle -or $taskHandle -eq [IntPtr]::Zero) {
      return (& $taskUnavailable 'process-handle-unavailable')
    }
    $taskRow=[pscustomobject]@{Pid=$Process.Id;Name=$Identity.Name;Started=$taskStarted.ToString('o');WorkingBytes=$Process.WorkingSet64;PrivateBytes=$Process.PrivateMemorySize64;Handles=$Process.HandleCount;Threads=$Process.Threads.Count;CpuSeconds=$Process.CPU;GdiObjects=[OrgStressGui]::GetGuiResources($taskHandle,0);UserObjects=[OrgStressGui]::GetGuiResources($taskHandle,1);ReadBytes=$Identity.ReadTransferCount;WriteBytes=$Identity.WriteTransferCount}
    if ($Process.HasExited) { return (& $taskUnavailable 'process-exited-during-snapshot') }
    return [pscustomobject]@{Row=$taskRow;Unavailable=$null}
  } catch {
    # An exited process is explicit unavailable data; unrelated failures still fail.
    if ($Process.HasExited) { return (& $taskUnavailable 'process-exited-during-snapshot') }
    throw
  }
}
