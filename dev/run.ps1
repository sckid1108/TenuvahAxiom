# Run Tenuvah Axiom in dev mode with the project-local TinyJS CLI, venv, and isolated profile.
#   pwsh -File dev\run.ps1            # interactive
#   pwsh -File dev\run.ps1 -SelfTest  # native UI self-test, writes dev\ui-test-results.json
#   pwsh -File dev\run.ps1 -Gallery   # screenshot every skin x theme -> dev\screenshots\skins\
#   pwsh -File dev\run.ps1 -SelfTest -Packaged 'dev\build\x\Tenuvah Axiom\Tenuvah Axiom.exe'
#                                     # the same, against a built exe and its bundled Python (no dev venv)
param([switch]$SelfTest, [switch]$Gallery, [string]$Packaged)
if ($Gallery) { $SelfTest = $true }
$ErrorActionPreference = 'Stop'   # first: a wrong -Packaged path must stop the run, not fall back to testing the dev sources
if ($Packaged) { $Packaged = (Resolve-Path $Packaged).Path }  # before any Push-Location
$dev = $PSScriptRoot
$tiny = Join-Path $dev 'tinyjs-0.80.0'
$profileDir = Join-Path $dev 'profile'
$set = @{
    PATH             = "$tiny;$env:PATH"
    TINYJS_HOME      = $tiny
    APPDATA          = Join-Path $profileDir 'AppData\Roaming'
    LOCALAPPDATA     = Join-Path $profileDir 'AppData\Local'
    USERPROFILE      = $profileDir
    TEMP             = Join-Path $profileDir 'temp'
    TMP              = Join-Path $profileDir 'temp'
    TENUVAH_PYTHON   = if ($Packaged) { $null } else { Join-Path $dev 'venv\Scripts\python.exe' }  # packaged: its own runtime
    TENUVAH_DEV      = $dev
    TENUVAH_SELFTEST = if ($Gallery) { 'gallery' } elseif ($SelfTest) { '1' } else { $null }
}
# WebView2 known-folder lookup needs these to exist under an isolated USERPROFILE.
foreach ($p in 'AppData\Roaming', 'AppData\Local', 'Documents', 'Desktop', 'Downloads', 'temp') {
    New-Item -ItemType Directory -Force -Path (Join-Path $profileDir $p) | Out-Null
}
$saved = @{}
foreach ($k in $set.Keys) { $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process') }
# $null removes the variable ([NullString] keeps PowerShell from passing an empty string instead).
function Set-Env($vars) { foreach ($k in $vars.Keys) { [Environment]::SetEnvironmentVariable($k, ($vars[$k] ?? [NullString]::Value), 'Process') } }
$results = Join-Path $dev 'ui-test-results.json'
# One dev run at a time: two would share the profile (settings backup, data files, self-test results) and overwrite each other.
$lock = [Threading.Mutex]::new($false, 'Local\TenuvahAxiom.DevRun')
try { $locked = $lock.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }   # the last run was killed
if (-not $locked) { throw 'Tenuvah Axiom is already running from dev\run.ps1: close it first (one instance at a time)' }
try {
    Set-Env $set
    if ($SelfTest) { Remove-Item $results -ErrorAction SilentlyContinue }
    # Tests flip settings (mode, skin, input view…) in the shared store; put the user's back afterwards.
    # (Their variables/memory/history are untouched: test runs use a separate data folder.)
    $storeFile = Join-Path $profileDir 'AppData\Roaming\local.tenuvah.axiom\store.json'
    # The copy is kept on disk: a run that is killed never reaches its finally, and the next run restores it first.
    $storeKept = "$storeFile.before-selftest"
    if (Test-Path $storeKept) { Move-Item -LiteralPath $storeKept -Destination $storeFile -Force }
    $storeBefore = $SelfTest -and (Test-Path $storeFile)
    if ($storeBefore) { Copy-Item -LiteralPath $storeFile -Destination $storeKept -Force }
    # `tinyjs dev` reloads the page on ANY change event under app\src (cli.js watchTree), and libuv on Windows reports
    # last-access-time updates as changes. NTFS last-access updates are on here (fsutil DisableLastAccess = 2), so the
    # page's own reads of Plotly, MathLive, fonts… reloaded it 6–8 times per start (2026-11-07, 0.72.0: the page came up
    # 87–116 s after the backend). NTFS rewrites an access time only when it is over an hour old, so reading every
    # file first leaves nothing for the watcher to see: 0 reloads, page 0.5 s after the backend.
    # ponytail: a dev session longer than an hour can still get one stray reload; the real fix is upstream (the
    # watcher ignoring access-only changes). If a reload does happen, the self-test starts over and its report retries.
    if (-not $Packaged) { Get-ChildItem -Recurse -File (Join-Path $dev '..\app\src'), (Join-Path $dev '..\app\resources') | ForEach-Object { [void][IO.File]::ReadAllBytes($_.FullName) } }
    # Watchdog: a stuck test run gets its window closed after 5 minutes instead of hanging forever.
    $watchdog = if ($SelfTest) {
        # (only the copy under test: a process from the dev folder or the packaged folder, never an installed copy the user has open)
        Start-Job -ArgumentList $(if ($Packaged) { Split-Path $Packaged } else { $dev }) -ScriptBlock {
            param($root)
            Start-Sleep -Seconds 300
            Get-Process launcher-win, launcher -ErrorAction SilentlyContinue |
                Where-Object { $_.Path -and $_.Path.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) } |
                ForEach-Object { if (-not $_.CloseMainWindow()) { $_.Kill() } }
        }
    }
    Push-Location (Join-Path $dev '..\app')
    # Test runs keep the dev output (reloads, restarts, errors) in dev\last-run.log for diagnosis.
    try {
        if ($Packaged) {
            # Run the built exe from an unrelated working directory, so a cwd-relative path would show up as a failure.
            # The exe hands off to a relaunched copy of itself and exits at once, so wait on the app's processes
            # (anything running from its folder: the exe, launcher.exe, the bundled python.exe) instead.
            Set-Location $env:TEMP
            $folder = Split-Path $Packaged
            $mine = { Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($folder, [StringComparison]::OrdinalIgnoreCase) } }
            if (& $mine) { throw "Close the running copy of $Packaged first" }
            Start-Process -FilePath $Packaged
            for ($i = 0; $i -lt 150 -and -not (& $mine); $i++) { Start-Sleep -Milliseconds 200 }
            while (& $mine) { Start-Sleep -Milliseconds 500 }
        } elseif ($SelfTest) { & (Join-Path $tiny 'tinyjs.cmd') dev 2>&1 | Tee-Object -FilePath (Join-Path $dev 'last-run.log') } else { & (Join-Path $tiny 'tinyjs.cmd') dev }
    } finally {
        Pop-Location
        if ($watchdog) { Stop-Job $watchdog; Remove-Job $watchdog -Force }
        if ($storeBefore) { Move-Item -LiteralPath $storeKept -Destination $storeFile -Force }
    }
} finally {
    Set-Env $saved
    $lock.ReleaseMutex(); $lock.Dispose()
}
if ($SelfTest) {
    if (-not (Test-Path $results)) { Write-Error 'UI self-test produced no results (crashed, or stopped by the 5-minute watchdog)' }
    $r = Get-Content $results -Raw | ConvertFrom-Json
    $r.results | Format-Table name, pass, shown -AutoSize | Out-String -Width 200 | Write-Host
    Write-Host "UI self-test: $($r.passed)/$($r.total) passed in $($r.ms) ms"
    if ($r.passed -ne $r.total) { exit 1 }
}
