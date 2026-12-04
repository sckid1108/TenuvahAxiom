# Rasterize app/src/frontend/brand/icons/*.svg -> same-name 256px PNGs in app/resources/icons (runtime taskbar icons, read by the backend),
# plus the default skin at 1024px as app/icon.png (the exe/bundle icon TinyJS builds from).
#   pwsh -File dev\brand\export-icons.ps1 [-Default aurora]
param([string]$Default = 'aurora')
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$icons = Join-Path $root 'app\src\frontend\brand\icons'
$tmp = Join-Path $PSScriptRoot 'tmp'
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found' }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

function Render($svg, $png, $size) {
    $html = Join-Path $tmp 'icon.html'
    $src = ([Uri]$svg).AbsoluteUri
    Set-Content $html "<!doctype html><html><body style='margin:0;background:transparent'><img src='$src' width='$size' height='$size' style='display:block'></body></html>"
    # Isolated profile under dev/: never touches the user's Edge profile.
    # Rendered beside the others in dev\brand\tmp and moved into place only when it exists: a failed render
    # leaves the shipped PNG as it was (it used to be deleted first).
    $new = Join-Path $tmp ([IO.Path]::GetFileName($png))
    Remove-Item $new -ErrorAction SilentlyContinue
    Start-Process $edge -Wait -WindowStyle Hidden -ArgumentList @(
        '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
        "--user-data-dir=$tmp\edge-profile", '--default-background-color=00000000',
        "--window-size=$size,$size", "--screenshot=$new", ([Uri]$html).AbsoluteUri)
    if (-not (Test-Path $new) -or (Get-Item $new).Length -lt 200) { throw "Render failed: $png (the existing file was kept)" }
    Move-Item $new $png -Force
}

try {
    foreach ($svg in Get-ChildItem $icons -Filter *.svg) {
        $png = Join-Path $root "app\resources\icons\$($svg.BaseName).png"
        Render $svg.FullName $png 256
        Write-Host "$($svg.BaseName).png"
    }
    $appIcon = Join-Path $root 'app\icon.png'
    Render (Join-Path $icons "$Default.svg") $appIcon 1024
    Write-Host "app\icon.png <- $Default (1024px)"
} finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue   # the Edge profile, also after a failure
}
