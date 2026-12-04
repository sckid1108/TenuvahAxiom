# Capture the app window (title from app\tinyjs.json) to a PNG (works for WebView2 via PW_RENDERFULLCONTENT).
#   pwsh -File dev\snap.ps1 [-Out dev\screenshots\calc.png]
param([string]$Out = (Join-Path $PSScriptRoot 'screenshots\calc.png'))
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
}
'@
$title = (Get-Content (Join-Path $PSScriptRoot '..\app\tinyjs.json') -Raw | ConvertFrom-Json).title
$p = Get-Process launcher-win -ErrorAction SilentlyContinue | Where-Object MainWindowTitle -eq $title | Select-Object -First 1
if (-not $p) { Write-Error "$title window not found" }
$r = New-Object W+R; [void][W]::GetWindowRect($p.MainWindowHandle, [ref]$r)
$bmp = New-Object System.Drawing.Bitmap ($r.Ri - $r.L), ($r.B - $r.T)
$g = [System.Drawing.Graphics]::FromImage($bmp); $dc = $g.GetHdc()
[void][W]::PrintWindow($p.MainWindowHandle, $dc, 2); $g.ReleaseHdc($dc)
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
Write-Host $Out
