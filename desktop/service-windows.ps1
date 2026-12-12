# One scheduler connection and one process snapshot for all managed components.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Root,
  [Parameter(Mandatory)][ValidateSet('Status','Start','Stop','Restart','Repair')][string]$Operation,
  [int]$Port, [string]$Targets = '')
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).Path.TrimEnd('\')
. (Join-Path $PSScriptRoot 'ssh-tunnel-windows.ps1') -Root $Root -Action Library
$ssh = if (Test-Path -LiteralPath $envPath) { Get-TunnelConfig } else { @{ managed = $false } }
$tokenPath = Join-Path $Root 'data\cloudflared-token'
$cloud = Test-Path -LiteralPath $tokenPath
$wrapper = Join-Path $Root 'scripts\run-hidden-windows.vbs'
$hostScript = Join-Path $Root 'scripts\background-task-windows.mjs'
$sshScript = (Get-ManagerPaths).supervisor
$names = [ordered]@{ Server = 'CodexRemote'; Tunnel = 'CodexRemoteTunnel' }
if ($ssh.managed) {
  if ($ssh.taskName -in $names.Values) { throw 'Invalid SSH task name.' }
  $names.SshTunnel = $ssh.taskName
  $forward = "-R 127.0.0.1:$($ssh.remotePort):127.0.0.1:$($ssh.localPort)"
}
$scheduler = New-Object -ComObject Schedule.Service
$scheduler.Connect()
$folder = $scheduler.GetFolder('\')
function Read-Job($role) {
  try { $job = $folder.GetTask($names[$role]) }
  catch {
    if ($_.Exception.HResult -eq -2147024894 -or $_.Exception.InnerException.HResult -eq -2147024894) { return $null }
    throw
  }
  $actions = $job.Definition.Actions
  $item = $actions.Item(1)
  $line = [string]$item.Arguments
  $owned = $actions.Count -eq 1 -and $item.WorkingDirectory.TrimEnd('\') -eq $Root
  $valid = $owned -and $item.Path -eq (Join-Path $env:WINDIR 'System32\wscript.exe') -and
    $line.Contains(('"' + $wrapper + '"'))
  if ($role -eq 'SshTunnel') {
    $valid = $valid -and $line.Contains(('"' + $sshScript + '"')) -and $line.EndsWith(('"' + $Root + '"'))
  } else {
    $valid = $valid -and $line.Contains(('"' + $hostScript + '" "' + $role.ToLowerInvariant() + '"')) -and
      $line.Contains((Join-Path $env:ProgramData 'CodexRemoteNode\'))
  }
  return @{ job = $job; owned = $owned; valid = $valid; enabled = [bool]$job.Enabled; running = $job.State -eq 4 }
}
function Read-Processes {
  $groups = @{ Server = @(); Tunnel = @(); SshTunnel = @(); backend = @(); ssh = @(); edge = @() }
  $entry = Join-Path $Root 'dist-server\server\index.js'
  $supervisor = Join-Path $Root 'dist-server\server\cli\tunnel-supervisor.js'
  $watcher = Join-Path $Root 'scripts\watch-network-windows.ps1'
  $items = ([wmisearcher]"SELECT Name,CommandLine,ProcessId,CreationDate FROM Win32_Process WHERE Name LIKE 'node%.exe' OR Name='wscript.exe' OR Name='cloudflared.exe' OR Name='powershell.exe' OR Name='ssh.exe'").Get()
  foreach ($item in $items) {
    $line = [string]$item.CommandLine
    if (-not $line) { continue }
    $node = $item.Name -like 'node*.exe'
    $wrapped = $item.Name -eq 'wscript.exe' -and $line.Contains($wrapper)
    if ($node -and $line.Contains($entry)) { $groups.backend += $item; $groups.Server += $item }
    elseif (($node -or $wrapped) -and $line.Contains($hostScript)) {
      if ($line -match '(?:^|\s)"?server"?(?:\s|$)') { $groups.Server += $item }
      if ($line -match '(?:^|\s)"?tunnel"?(?:\s|$)') { $groups.Tunnel += $item }
    } elseif ($item.Name -eq 'cloudflared.exe' -and $line.Contains($tokenPath)) {
      $groups.Tunnel += $item; $groups.edge += $item
    } elseif (($node -and $line.Contains($supervisor)) -or ($item.Name -eq 'powershell.exe' -and $line.Contains($watcher))) {
      $groups.Tunnel += $item
    } elseif ($ssh.managed -and ($wrapped -or $item.Name -eq 'powershell.exe') -and $line.Contains($sshScript)) {
      $groups.SshTunnel += $item
    } elseif ($ssh.managed -and $item.Name -eq 'ssh.exe' -and $line.Contains($ssh.key) -and
      $line.Contains($forward) -and $line.Contains("$($ssh.user)@$($ssh.host)")) {
      $groups.SshTunnel += $item; $groups.ssh += $item
    }
  }
  return $groups
}
$jobs = @{}
$compatible = $true
$conflict = $false
$roles = @('Server')
if ($cloud) { $roles += 'Tunnel' }
if ($ssh.managed) { $roles += 'SshTunnel' }
foreach ($role in $names.Keys) {
  $jobs[$role] = Read-Job $role
  if ($jobs[$role] -and -not $jobs[$role].owned) { $conflict = $true }
  if (($role -in $roles -or $jobs[$role]) -and -not $jobs[$role].valid) { $compatible = $false }
}
if ($Operation -eq 'Status' -and -not $compatible) {
  @{ compatible = $false } | ConvertTo-Json -Compress
  return
}
if (-not $compatible -or $conflict) { throw 'Service identity changed. Refresh before retrying.' }
$groups = Read-Processes
$running = $groups.backend.Count -gt 0
if ($Operation -eq 'Status') {
  $sshStatus = if ($ssh.managed) {
    @{ supported = $true; installed = $true; enabled = $jobs.SshTunnel.enabled; supervised = $true
       running = $jobs.SshTunnel.running; ready = $jobs.SshTunnel.running -and $groups.ssh.Count -gt 0
       sshRunning = $groups.ssh.Count -gt 0; conflict = $false }
  } else { @{} }
  @{ compatible = $true; ssh = $sshStatus; service = @{
    installed = $true; enabled = $jobs.Server.enabled; running = $running; conflict = $conflict
    tunnelManaged = $cloud; tunnelEnabled = [bool]$jobs.Tunnel.enabled; edgeRunning = $groups.edge.Count -gt 0
    backendPids = @($groups.backend | ForEach-Object { $_.ProcessId }); fast = $true
    active = ($groups.Server.Count + $groups.Tunnel.Count + $groups.SshTunnel.Count) -gt 0
  }} | ConvertTo-Json -Depth 4 -Compress
  return
}

if ($Port -lt 1 -or $Port -gt 65535) { throw 'Invalid server port.' }
if ($Operation -eq 'Repair') {
  $roles = @($Targets.Split(',') | Select-Object -Unique)
  if (-not $jobs.Server.enabled -or ($roles | Where-Object { $_ -notin $names.Keys -or -not $jobs[$_].enabled })) {
    throw 'Service disabled or unavailable. Start Remote first.'
  }
  if ('Tunnel' -in $roles -and -not $cloud) { throw 'No managed tunnel.' }
} elseif ($Operation -eq 'Stop' -and -not $cloud -and $jobs.Tunnel) { $roles += 'Tunnel' }
function Test-Port {
  return [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
    Where-Object { $_.Port -eq $Port -and $_.Address.ToString() -in @('127.0.0.1','0.0.0.0','::') })
}
if ('Server' -in $roles -and -not $running -and (Test-Port)) { throw 'Unowned Remote port.' }
if ($Operation -ne 'Stop' -and 'SshTunnel' -in $roles -and -not (Test-Path -LiteralPath $ssh.key -PathType Leaf)) {
  $roles = @($roles | Where-Object { $_ -ne 'SshTunnel' })
  if (-not $roles.Count) { throw 'SSH key unavailable.' }
}
if ($Operation -ne 'Start') {
  foreach ($role in $roles) {
    $current = Read-Job $role
    if (-not $current.valid -or ($Operation -eq 'Repair' -and -not $current.enabled)) { throw 'Task changed.' }
    if ($Operation -eq 'Stop') { $current.job.Enabled = $false }
    if ($current.running -or $current.job.State -eq 2) { $current.job.Stop(0) }
  }
  # Resolve the same identity again after Scheduler teardown, never a bare saved PID.
  $deadline = [DateTime]::UtcNow.AddSeconds(5)
  do {
    $remaining = @($roles | ForEach-Object { $groups[$_] })
    foreach ($item in $remaining) {
      $current = ([wmisearcher]"SELECT CommandLine,CreationDate FROM Win32_Process WHERE ProcessId=$($item.ProcessId)").Get() | Select-Object -First 1
      if ($current -and $current.CommandLine -eq $item.CommandLine -and $current.CreationDate -eq $item.CreationDate) {
        Stop-Process -Id $item.ProcessId -Force -ErrorAction SilentlyContinue
      }
    }
    $groups = Read-Processes
    $remaining = @($roles | ForEach-Object { $groups[$_] })
    $busy = @($roles | Where-Object { (Read-Job $_).job.State -in @(2,4) })
    if ($remaining.Count -eq 0 -and $busy.Count -eq 0) { break }
    Start-Sleep -Milliseconds 120
  } while ([DateTime]::UtcNow -lt $deadline)
  if ($remaining.Count -or $busy.Count) { throw 'Owned process did not exit.' }
  if ('Server' -in $roles -and (Test-Port)) { throw 'Previous listener still present.' }
  if ($Operation -eq 'Stop') { return }
}
# Queue all starts before waiting for readiness. Do not enable a disabled task on repair.
foreach ($role in $roles) {
  $current = Read-Job $role
  if (-not $current.valid -or ($Operation -eq 'Repair' -and (-not $current.enabled -or -not (Read-Job 'Server').enabled))) {
    throw 'Task disabled or changed.'
  }
  if ($current.job.State -in @(2,4)) { continue }
  if ($groups[$role].Count) { throw 'Existing process outside running task; use Restart.' }
  if ($role -eq 'Server' -and (Test-Port)) { throw 'Remote port already occupied.' }
  if ($role -eq 'SshTunnel') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'ssh-tunnel-supervisor.ps1') -Destination $sshScript -Force
  }
  if (-not $current.enabled) { $current.job.Enabled = $true }
  $null = $current.job.Run($null)
}
