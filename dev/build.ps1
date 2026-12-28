# Build the portable ZIP: dev\build\TenuvahAxiom-<version>-win-<x64|arm64>.zip (x64 or ARM64: the dev venv's Python decides)
# Unzip anywhere and run "Tenuvah Axiom\Tenuvah Axiom.exe": no installer, no admin, nothing outside the folder:
# "portable" (tinyjs.json) keeps the user's data in "Tenuvah Axiom\data\". Needs WebView2 (built into Windows 10/11).
#   pwsh -File dev\build.ps1              # reuse dev\build\runtime if present
#   pwsh -File dev\build.ps1 -NewRuntime  # rebuild the bundled Python first
param([switch]$NewRuntime)
$ErrorActionPreference = 'Stop'
$dev = $PSScriptRoot
$app = (Resolve-Path (Join-Path $dev '..\app')).Path
$out = Join-Path $dev 'build'
$tiny = Join-Path $dev 'tinyjs-0.86.0\tinyjs.cmd'
$cfg = Get-Content (Join-Path $app 'tinyjs.json') -Raw | ConvertFrom-Json
$product = $cfg.title  # "Tenuvah Axiom": folder and exe name
if (-not $product -or -not $cfg.version -or -not $cfg.name) { throw 'tinyjs.json needs title, name and version' }  # (an empty title would make the stage folder dev\build itself)

# 1. Bundled Python (cached; see dev\build\make_runtime.py)
$pyArgs = @((Join-Path $out 'make_runtime.py')); if ($NewRuntime) { $pyArgs += '--force' }
& (Join-Path $dev 'venv\Scripts\python.exe') @pyArgs
if ($LASTEXITCODE) { throw 'make_runtime.py failed' }
# The tests run on the venv's Python; the ZIP ships the cached runtime. Say so when they have drifted apart.
$shipPy = & (Join-Path $out 'runtime\python.exe') -c "import sys; print(sys.version.split()[0])"
$testPy = & (Join-Path $dev 'venv\Scripts\python.exe') -c "import sys; print(sys.version.split()[0])"
# x64 or ARM64 follows the dev venv's Python (its runtime ships); TinyJS builds for the machine it runs on
$arch = @{ 'win-amd64' = 'x64'; 'win-arm64' = 'arm64' }[(& (Join-Path $out 'runtime\python.exe') -c "import sysconfig; print(sysconfig.get_platform())")]
if (-not $arch) { throw 'The bundled Python is neither win-amd64 nor win-arm64' }
if ($shipPy -ne $testPy) { Write-Warning "The ZIP ships Python $shipPy but the tests ran on $testPy (dev venv). -NewRuntime rebuilds the bundled Python from the venv's; dev/linux/build-linux.sh pins its own." }

# 2. TinyJS build -> app\dist (moved out below so app\ stays sources only)
Remove-Item -Recurse -Force (Join-Path $app 'resources\python\__pycache__') -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force (Join-Path $app 'dist') -ErrorAction SilentlyContinue
Push-Location $app
try { & $tiny build; if ($LASTEXITCODE) { throw "tinyjs build failed ($LASTEXITCODE)" } } finally { Pop-Location }

# 3. Stage "Tenuvah Axiom\": TinyJS output + bundled Python + README
$stage = Join-Path $out $product
Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
Move-Item (Join-Path $app 'dist') $stage
Rename-Item (Join-Path $stage "$($cfg.name).exe") "$product.exe"
robocopy (Join-Path $out 'runtime') (Join-Path $stage 'resources\runtime') /E /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "copying the runtime failed (robocopy $LASTEXITCODE)" }
# Slim the staged copy (the cached dev\build\runtime stays whole): unused SciPy/SymPy parts out, compiled-only Python,
# SymPy/mpmath and the standard library in zips. It runs the helper selftest before and after, and fails the build if
# the slim runtime doesn't pass (dev\build\slim_runtime.py; 220 MB / 5,385 files -> 146 MB / 1,117 files on 0.1.9).
& (Join-Path $stage 'resources\runtime\python.exe') -I (Join-Path $out 'slim_runtime.py') (Join-Path $stage 'resources\runtime') (Join-Path $app 'resources\python')
if ($LASTEXITCODE) { throw 'slimming the runtime failed' }
# the app's own scripts ship compiled only too: calc_helper.pyc beside its siblings (-b), sources removed
& (Join-Path $stage 'resources\runtime\python.exe') -I -m compileall -q -b --invalidation-mode unchecked-hash (Join-Path $stage 'resources\python')
if ($LASTEXITCODE) { throw 'compiling the helper scripts failed' }
Remove-Item (Join-Path $stage 'resources\python\*.py'), (Join-Path $stage 'resources\python\__pycache__') -Recurse -Force -ErrorAction SilentlyContinue
@"
$product $($cfg.version) — portable (Windows 10/11, 64-bit)

Run:      double-click "$product.exe". No installation, no administrator rights.
Data:     everything the app saves (settings, history, memory, variables, crash logs, its browser
          profile) stays in the data folder here. Nothing is written to %APPDATA% or the registry.
Move:     move or copy the whole "$product" folder anywhere (Desktop, USB stick, C:\Tools).
Update:   unzip the new version, then copy this folder's data folder into it.
Remove:   delete this folder.
Needs:    Microsoft Edge WebView2 Runtime (built into Windows 10 and 11).

Bundled:  Python $((& (Join-Path $stage 'resources\runtime\python.exe') -c "import sys; print(sys.version.split()[0])")) with NumPy, SciPy, SymPy, mpmath and Pint
          (resources\runtime; licences in resources\runtime\LICENSE.txt and Lib\site-packages\*.dist-info),
          Plotly.js and MathLive (MIT). Help > About lists every version.

Help:     F1 (Help > User manual) explains every mode and lists every function (sums and products,
          piecewise functions, |x|, vector calculus, units, matrices...) with Try-it examples.
"@ | Set-Content (Join-Path $stage 'README.txt') -Encoding utf8
# "portable": the app keeps its data in data\ only if that folder exists, so the ZIP carries it (with a note,
# so no unzip tool drops it as empty)
New-Item -ItemType Directory (Join-Path $stage 'data') | Out-Null
@"
Tenuvah Axiom keeps everything it saves in this folder: settings, history, memory, variables,
crash logs and its browser profile. Keep it with the app; copy it to a new version's folder to keep
your data. Without this folder the app falls back to the usual per-user location.
"@ | Set-Content (Join-Path $stage 'data\README.txt') -Encoding utf8

# 4. ZIP (Windows' built-in bsdtar: fast, keeps file times). Written beside the old one and checked before it replaces
#    it, so a failed or interrupted run leaves the last good ZIP as it was (review 2026-12-02 #20). The temporary
#    name still ends in .zip: tar -a picks the format from it.
$zip = Join-Path $out "TenuvahAxiom-$($cfg.version)-win-$arch.zip"
$partial = $zip -replace '\.zip$', '.partial.zip'
Remove-Item $partial -ErrorAction SilentlyContinue
$files = Get-ChildItem $stage -Recurse -File
try {
    tar.exe -a -c -f $partial -C $out $product
    if ($LASTEXITCODE) { throw 'zip failed' }
    $entries = @(tar.exe -t -f $partial) | Where-Object { $_ -notmatch '/$' }
    if ($LASTEXITCODE) { throw 'zip unreadable' }
    $need = "$product/$product.exe", "$product/launcher.exe", "$product/app-files/entry.js", "$product/resources/runtime/python.exe", "$product/resources/python/calc_helper.pyc", "$product/data/README.txt"
    $missing = $need | Where-Object { $entries -notcontains $_ }
    if ($missing) { throw "zip lacks $($missing -join ', ')" }
    if ($entries -match '/resources/python/[^/]+\.py$') { throw 'zip holds Python source in resources/python' }
    if ($entries.Count -ne $files.Count) { throw "zip holds $($entries.Count) files, the staged folder $($files.Count)" }
    Move-Item -Force $partial $zip   # same folder, so a rename: the old ZIP is replaced only now
} catch {
    Remove-Item $partial -ErrorAction SilentlyContinue
    throw
}
'{0}: {1:N0} files, {2:N0} MB unzipped, {3:N0} MB zip' -f $zip, $files.Count, (($files | Measure-Object Length -Sum).Sum / 1MB), ((Get-Item $zip).Length / 1MB)
'SHA-256 ' + (Get-FileHash $zip -Algorithm SHA256).Hash
