# Combine the gallery screenshots (dev\run.ps1 -Gallery) into one PNG that renders anywhere.
#   pwsh -File dev\contact-sheet.ps1
Add-Type -AssemblyName System.Drawing
$d = Join-Path $PSScriptRoot 'screenshots\skins'
$names = [ordered]@{ aurora = 'Aurora (default)'; fluent = 'Fluent teal'; scope = 'Scope amber'; indigo = 'Indigo ink'; keystone = 'Classic orange'; pcb = 'PCB green' }
$rows = @(
  , @('graph-editor', 'graph-math-rows', 'Graphing: equation editor popup (live)   |   Math row display')
  , @('graph-settings', 'graph-polar', 'Graph settings (polar)   |   Polar graph paper')
  , @('graph-cylindrical', 'graph-spherical', 'Cylindrical surfaces   |   Spherical r = f(θ, φ)')
  , @('graph-2d', 'graph-3d', 'Graphing: functions, polar, implicit, slider, points of interest   |   3D surface + curve')
  , @('graph-complex', 'graph-units', 'Complex domain colouring   |   Units on the axes')
  , @('scale-db-logx', 'scale-loglog', 'Plot scales: dB over log x   |   log-log')
  , @('date-diff', 'date-add', 'Date calculation: difference   |   add or subtract')
  , @('mini-mode', 'standard-text', 'Mini mode (always on top)   |   Standard (text view, live preview)')
  , @('scientific-equation', 'symbols-palette', 'Scientific (equation view)   |   Symbols palette')
  , @('physics-solve', 'physics-bode', 'Physics: projectile angles with steps   |   RLC band-pass with Bode plot')
  , @('conversion', 'constants', 'Conversion (category + any Pint unit)   |   Constants (CODATA 2022)')
  , @('symbolic-solve', 'symbolic-derivative', 'Symbolic solver: quadratic with steps   |   derivative steps (equation view)')
  , @('symbolic-ode', 'unit-warning', 'Numeric ODE (damped oscillator)   |   Live unit-conflict warning')
  , @('programmer-keypad', 'programmer-ieee', "Programmer (1's / 2's complement)   |   IEEE 754")
  , @('panel-variables', 'nav-open', 'Variables panel   |   Hamburger navigation')
  , @('narrow-flyout', 'settings-dialog', 'Narrow window: panel flyout   |   Settings')
)
foreach ($k in $names.Keys) { $rows += , @("$k-dark", "$k-light", "$($names[$k])   (dark | light)") }
$w = 558; $h = 340; $lab = 30; $gap = 12
$sheet = New-Object Drawing.Bitmap (2 * $w + 3 * $gap), ($rows.Count * ($h + $lab + $gap) + $gap)
$g = [Drawing.Graphics]::FromImage($sheet); $g.Clear([Drawing.Color]::FromArgb(32, 32, 32))
$g.InterpolationMode = 'HighQualityBicubic'; $g.TextRenderingHint = 'AntiAlias'
$font = New-Object Drawing.Font 'Segoe UI', 13, ([Drawing.FontStyle]::Bold)
$y = $gap
foreach ($r in $rows) {
  $g.DrawString($r[2], $font, [Drawing.Brushes]::WhiteSmoke, $gap, $y + 4)
  for ($i = 0; $i -lt 2; $i++) {
    $img = [Drawing.Image]::FromFile((Join-Path $d "$($r[$i]).png"))
    $scale = [Math]::Min($w / $img.Width, $h / $img.Height)   # keep aspect (narrow shots are smaller)
    $g.DrawImage($img, $gap + $i * ($w + $gap), $y + $lab, [int]($img.Width * $scale), [int]($img.Height * $scale)); $img.Dispose()
  }
  $y += $h + $lab + $gap
}
$out = Join-Path $d 'contact-sheet.png'
$sheet.Save($out, [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $sheet.Dispose()
Write-Host $out
