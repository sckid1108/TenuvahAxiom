# PNG capture of a visible window by its exact title (works for the packaged app, whose host is launcher.exe):
#   pwsh -File dev\snap-title.ps1 -Title 'Tenuvah Axiom' -Out dev\screenshots\x.png
param([string]$Title = 'Tenuvah Axiom', [Parameter(Mandatory)][string]$Out)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class ST {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
}
'@
$script:hit = [IntPtr]::Zero
[void][ST]::EnumWindows({ param($w, $l) $sb = New-Object Text.StringBuilder 256; [void][ST]::GetWindowText($w, $sb, 256)
  if ($sb.ToString() -eq $Title -and [ST]::IsWindowVisible($w)) { $script:hit = $w; return $false }; return $true }, [IntPtr]::Zero)
if ($script:hit -eq [IntPtr]::Zero) { throw "no visible window titled '$Title'" }
$r = New-Object ST+R; [void][ST]::GetWindowRect($script:hit, [ref]$r)
$bmp = New-Object Drawing.Bitmap ($r.Ri - $r.L), ($r.B - $r.T); $g = [Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size); $bmp.Save($Out); $g.Dispose(); $bmp.Dispose()
(Resolve-Path $Out).Path
