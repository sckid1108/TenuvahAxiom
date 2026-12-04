# Native checks the in-page self-test can't do: real keystrokes (SendKeys), the minimum content size, and window
# frame restore across a real restart. Uses the dev profile's data; leaves settings, memory and history as found.
#   pwsh -File dev\native-check.ps1                       # tinyjs dev
#   pwsh -File dev\native-check.ps1 -Packaged <exe>        # a built Tenuvah Axiom.exe (window host: launcher.exe)
#   add -RestoreOnly to run only the minimum size and frame-restore checks (no keystrokes)
#   -At 'x,y' moves the window there for the restore checks (e.g. '-1800,140' = a monitor left of the primary)
param([string]$Packaged, [switch]$RestoreOnly, [string]$At = '210,140')
$ErrorActionPreference = 'Stop'
$dev = $PSScriptRoot
$host_ = if ($Packaged) { 'launcher' } else { 'launcher-win' }   # the process that owns the app's windows
# Only processes started from this folder are "the app": an installed copy the user has open is never typed into or closed.
$appRoot = if ($Packaged) { Split-Path (Resolve-Path $Packaged).Path } else { $dev }
function AppProcs { @(Get-Process $host_ -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($appRoot, [StringComparison]::OrdinalIgnoreCase) }) }
$data = Join-Path $dev 'profile\AppData\Roaming\local.tenuvah.axiom'
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class NW {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out R r);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
}
'@
$shell = New-Object -ComObject WScript.Shell
$results = [ordered]@{}
function Check($name, $pass, $shown = '') { $results[$name] = @{ pass = [bool]$pass; shown = "$shown" }; Write-Host ("{0,-40} {1} {2}" -f $name, $(if ($pass) { 'PASS' } else { 'FAIL' }), $shown) }
function Json($name) { $p = Join-Path $data "$name.json"; if (Test-Path $p) { Get-Content $p -Raw | ConvertFrom-Json } }
function Mode { try { (Json 'store').mode } catch { $null } }
# A key's effect lands asynchronously (page → backend → file), and under load later than any fixed sleep: wait for the
# expected state (a file mid-rename reads as an error: try again) instead of reading once. 2026-11-08: one read 700 ms
# after each key failed 1–3 keystroke checks per run, on 0.1.4 and 0.1.5 alike.
function WaitFor([scriptblock]$cond, [int]$ms = 5000) {
  $end = (Get-Date).AddMilliseconds($ms)
  do { try { if (& $cond) { return $true } } catch {}; Start-Sleep -Milliseconds 100 } while ((Get-Date) -lt $end)
  return $false
}
function Start-App {
  $runArgs = @('-NoProfile', '-File', (Join-Path $dev 'run.ps1')) + $(if ($Packaged) { @('-Packaged', "`"$Packaged`"") } else { @() })
  $script:proc = Start-Process pwsh -ArgumentList $runArgs -PassThru -WindowStyle Hidden
  for ($i = 0; $i -lt 150; $i++) {
    $w = Win 'Tenuvah Axiom'
    if ($w -ne [IntPtr]::Zero) {
      # Ready = the Python worker is up (started in backend init) + time for the page scripts to load.
      for ($j = 0; $j -lt 100 -and -not (Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object CommandLine -like '*calc_helper*'); $j++) { Start-Sleep -Milliseconds 200 }
      Start-Sleep -Seconds 3
      return $w
    }
    Start-Sleep -Milliseconds 200
  }
  throw 'App window did not appear'
}
function Stop-App($h) {
  [void][NW]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)  # WM_CLOSE, like the title bar's X
  $script:proc.WaitForExit(20000) | Out-Null
  if (-not $script:proc.HasExited) { throw 'The app did not quit when its window closed' }
}
# SendKeys types into whatever window is in front, so never send unless the app is verifiably foreground.
function Keys($h, $keys) {
  for ($i = 0; $i -lt 10 -and [NW]::GetForegroundWindow() -ne $h; $i++) {
    [void]$shell.AppActivate('Tenuvah Axiom'); [void][NW]::SetForegroundWindow($h); Start-Sleep -Milliseconds 300
  }
  if ([NW]::GetForegroundWindow() -ne $h) { throw "Tenuvah Axiom is not the foreground window; refusing to send '$keys'" }
  $shell.SendKeys($keys); Start-Sleep -Milliseconds 700
}
function Rect($h) { $r = New-Object NW+R; [void][NW]::GetWindowRect($h, [ref]$r); "$($r.L),$($r.T) $($r.Ri - $r.L)x$($r.B - $r.T)" }
# A visible window of the app's process with this title (wildcards allowed). Not Process.MainWindowTitle: with the
# manual open, Windows may report the manual as the process's main window.
function Win($title) {
  $ids = @((AppProcs).Id)
  $script:found = [IntPtr]::Zero
  [void][NW]::EnumWindows({ param($w, $l)
    $wp = 0; [void][NW]::GetWindowThreadProcessId($w, [ref]$wp)
    if ($ids -contains $wp -and [NW]::IsWindowVisible($w)) {
      $sb = New-Object Text.StringBuilder 256; [void][NW]::GetWindowText($w, $sb, 256)
      if ($sb.ToString() -like $title) { $script:found = $w; return $false }
    }
    return $true }, [IntPtr]::Zero)
  return $script:found
}
function ManualWin { Win '*User manual*' }
# The app saves a frame about once a second after it changes: wait until the stored value under $key changes from
# what it was (instead of sleeping a fixed 1.8 s and hoping); the Check that follows decides pass or fail.
function Stored($key) { try { (Json 'store').$key | ConvertTo-Json -Compress -Depth 5 } catch { $null } }
function WaitSaved($key, $before) { [void](WaitFor { (Stored $key) -ne $before } 6000); Start-Sleep -Milliseconds 200 }
function WaitManual { for ($i = 0; $i -lt 50 -and (ManualWin) -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 200 }; ManualWin }
$bigIcon = { param($w) [NW]::SendMessage($w, 0x7F, [IntPtr]1, [IntPtr]::Zero) }   # WM_GETICON, ICON_BIG

# Snapshot the user's settings/history/memory ON DISK; restored byte-for-byte when the checks finish. A run that was
# killed (tool timeout, closed terminal) never reaches its finally: its snapshot is still there and is restored first.
# (2026-11-08: the snapshot lived in memory only, and a stopped run left the profile's history and memory empty.)
$snapDir = Join-Path $data 'native-check-snapshot'
function Restore-Snapshot {
  if (-not (Test-Path $snapDir)) { return }
  # 'complete' is written last: a snapshot that was interrupted while being taken is thrown away, not restored
  # (a file missing from it would read as "the user had no such file" and delete theirs).
  if (-not (Test-Path (Join-Path $snapDir 'complete'))) { Remove-Item -Recurse -Force $snapDir; return }
  foreach ($f in 'store.json', 'history.json', 'memory.json') {
    $p = Join-Path $data $f; $s = Join-Path $snapDir $f
    if (Test-Path $s) { Copy-Item -LiteralPath $s -Destination $p -Force } else { Remove-Item -LiteralPath $p -ErrorAction SilentlyContinue }
  }
  Remove-Item -Recurse -Force $snapDir
}
if (AppProcs) { throw 'A copy of the app from this folder is already running: close it first' }
Restore-Snapshot   # left by a killed run
# …and the settings a killed `run.ps1 -SelfTest` left set aside (run.ps1 does the same at its start)
$kept = Join-Path $data 'store.json.before-selftest'
if (Test-Path $kept) { Move-Item -LiteralPath $kept -Destination (Join-Path $data 'store.json') -Force }
New-Item -ItemType Directory -Force $snapDir | Out-Null
foreach ($f in 'store.json', 'history.json', 'memory.json') {
  $p = Join-Path $data $f; if (Test-Path $p) { Copy-Item -LiteralPath $p -Destination (Join-Path $snapDir $f) }
}
Set-Content (Join-Path $snapDir 'complete') ok

try {
$h = Start-App
if (-not $RestoreOnly) {
# ── Real keystrokes ─────────────────────────────────────────────────────────
Keys $h '%3'   # known start mode, and wakes keyboard focus in the page
[void](WaitFor { (Mode) -eq 'graphing' })
Keys $h '%1'
Check 'Alt+1 -> Standard (real keys)' (WaitFor { (Mode) -eq 'standard' }) "mode=$(Mode)"
Keys $h '^a{DEL}2{+}3*4~'   # Standard: typing goes straight into the expression; Enter = equals
$ok = WaitFor { $t = @(Json 'history')[0]; $t.mode -eq 'standard' -and $t.result -eq '14' }
Check 'Standard: type 2+3*4, Enter = 14 (real keys)' $ok (@(Json 'history')[0] | ConvertTo-Json -Compress)
Keys $h '%3'
Check 'Alt+3 -> Graphing (real keys)' (WaitFor { (Mode) -eq 'graphing' }) "mode=$(Mode)"
Keys $h '%2'   # Scientific: Enter evaluates there (Graphing has no Enter-to-evaluate since Phase 4)
[void](WaitFor { (Mode) -eq 'scientific' })
Keys $h '^a{DEL}12{+}30~'
# Ctrl+M stores the current RESULT: only once the evaluation is back (it was sent after a fixed 800 ms before, and
# stored nothing when the answer came later).
[void](WaitFor { $t = @(Json 'history')[0]; $t.expr -eq '12+30' -and $t.result -eq '42' })
Keys $h '^m'
$ok = WaitFor { $m = @(Json 'memory'); $m.Count -ge 1 -and $m[0].display -eq '42' }
$why = "mode=$(Mode) view=$((Json 'store').inputView) history[0]=$((@(Json 'history')[0]) | ConvertTo-Json -Compress) memory=$(@(Json 'memory') | ConvertTo-Json -Compress)"
Check 'Enter evaluates, Ctrl+M stores (real keys)' $ok $why
Keys $h '^m'
Check 'Ctrl+M again adds a second item' (WaitFor { @(Json 'memory').Count -eq 2 }) "memory=$(@(Json 'memory').Count)"
Keys $h '^l'
Check 'Ctrl+L clears memory (real keys)' (WaitFor { @(Json 'memory').Count -eq 0 }) "memory=$(@(Json 'memory').Count)"
Keys $h '^+d'; Check 'Ctrl+Shift+D clears history (real keys)' (WaitFor { @(Json 'history').Count -eq 0 }) "history=$(@(Json 'history').Count)"

# ── Mini mode (Keep on top): real Alt+Up / Alt+Down; topmost and menu bar read from Win32 ──
$topmost = { ([NW]::GetWindowLong($h, -20) -band 0x8) -ne 0 }   # GWL_EXSTYLE & WS_EX_TOPMOST
$full = Rect $h
Keys $h '%{UP}'
$ok = WaitFor { (& $topmost) -and [NW]::GetMenu($h) -eq [IntPtr]::Zero -and (Rect $h) -ne $full }
Check 'Alt+Up: mini, topmost, no menu bar (real keys)' $ok "topmost=$(& $topmost) menu=$([NW]::GetMenu($h)) $(Rect $h)"
Keys $h '%{DOWN}'
$ok = WaitFor { -not (& $topmost) -and [NW]::GetMenu($h) -ne [IntPtr]::Zero -and (Rect $h) -eq $full }
Check 'Alt+Down: full view, menu bar back (real keys)' $ok "topmost=$(& $topmost) $(Rect $h), was $full"
}

# ── Minimum size: shrinking the window stops at 640 x 480 of page (the client area below the menu bar) ──
[void][NW]::ShowWindow($h, 9)
[void][NW]::SetWindowPos($h, [IntPtr]::Zero, 100, 100, 300, 200, 0x0014)
$c = New-Object NW+R
$ok = WaitFor { [void][NW]::GetClientRect($h, [ref]$c); $c.Ri -eq 640 -and $c.B -eq 480 } 3000
Check 'minimum content size 640 x 480' $ok "client $($c.Ri)x$($c.B)"

# ── Window frame restore ────────────────────────────────────────────────────
[void][NW]::ShowWindow($h, 9)  # SW_RESTORE
$atX, $atY = $At.Split(',') | ForEach-Object { [int]$_ }
$was = Stored 'window'
[void][NW]::SetWindowPos($h, [IntPtr]::Zero, $atX, $atY, 1000, 680, 0x0014)
WaitSaved 'window' $was
$moved = Rect $h
Stop-App $h
$h = Start-App
Check 'size + position restored after restart' ((Rect $h) -eq $moved) "before $moved, after $(Rect $h)"
$was = Stored 'window'
[void][NW]::ShowWindow($h, 3)  # SW_MAXIMIZE
WaitSaved 'window' $was
Stop-App $h
$h = Start-App
Check 'maximized restored after restart' ([NW]::IsZoomed($h))
$was = Stored 'window'
[void][NW]::ShowWindow($h, 9)
Check 'un-maximize returns to saved frame' (WaitFor { (Rect $h) -eq $moved } 3000) "expected $moved, got $(Rect $h)"
WaitSaved 'window' $was

# ── User manual window (2026-10-20): reopened at start if left open, its frame remembered, the app's icon ──
if (-not $RestoreOnly) {
  Keys $h '{F1}'
  Check 'F1 opens the manual window (real key)' ((WaitManual) -ne [IntPtr]::Zero)
}
Stop-App $h
# Mark it open in the (test profile's) settings, as an app closed with the manual open leaves it: no keys needed.
$storePath = Join-Path $data 'store.json'
$st = Get-Content $storePath -Raw | ConvertFrom-Json
$st | Add-Member -Force manualWindow ([pscustomobject]@{ open = $true })
[IO.File]::WriteAllText($storePath, ($st | ConvertTo-Json -Depth 10 -Compress))
$h = Start-App
$m = WaitManual
Check 'a manual left open reopens at start' ($m -ne [IntPtr]::Zero)
$ok = WaitFor { (& $bigIcon $m) -ne [IntPtr]::Zero -and [NW]::SendMessage($m, 0x7F, [IntPtr]0, [IntPtr]::Zero) -ne [IntPtr]::Zero }
Check 'manual window has the app icon (big and small)' $ok "big $(& $bigIcon $m), small $([NW]::SendMessage($m, 0x7F, [IntPtr]0, [IntPtr]::Zero))"
$was = Stored 'manualWindow'
[void][NW]::SetWindowPos($m, [IntPtr]::Zero, 260, 180, 820, 600, 0x0014)
WaitSaved 'manualWindow' $was
$mRect = Rect $m
Stop-App $h   # close the app with the manual still open
$h = Start-App
$m = WaitManual
Check 'closing the app closes the manual; it reopens at its place and size' ($m -ne [IntPtr]::Zero -and (Rect $m) -eq $mRect) "before $mRect, after $(if ($m -ne [IntPtr]::Zero) { Rect $m } else { 'not open' })"
[void][NW]::PostMessage($m, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)  # WM_CLOSE: the user closes the manual first
[void](WaitFor { (ManualWin) -eq [IntPtr]::Zero -and (Json 'store').manualWindow.open -eq $false })
Stop-App $h
$h = Start-App
Start-Sleep -Seconds 2
Check 'manual closed by the user stays closed next start' ((ManualWin) -eq [IntPtr]::Zero)
Stop-App $h
} finally {
  # Never leave the app running (e.g. after the foreground guard aborts); then put the user's
  # settings, history and memory back exactly as they were.
  $left = Win 'Tenuvah Axiom'
  if ($left -ne [IntPtr]::Zero) { [void][NW]::PostMessage($left, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
  if ($script:proc) { $script:proc.WaitForExit(20000) | Out-Null }
  # A copy still running would write its settings over the restored files: stop it first.
  AppProcs | ForEach-Object { try { $_.Kill() } catch {} }
  Start-Sleep -Milliseconds 300
  Restore-Snapshot
}

$failed = @($results.Values | Where-Object { -not $_.pass }).Count
Write-Host "native checks: $($results.Count - $failed)/$($results.Count) passed"
if ($failed) { exit 1 }
