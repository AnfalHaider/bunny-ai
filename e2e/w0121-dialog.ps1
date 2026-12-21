# Finds a native file dialog by its title, shoots it, then picks a path or cancels. Usage: powershell -File w0121-dialog.ps1 -Title <t> -Action pick|cancel [-Path <p>] -Shot <png>
param([string]$Title, [string]$Action, [string]$Path = '', [string]$Shot)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class W { public delegate bool CB(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] static extern bool EnumWindows(CB cb, IntPtr l);
 [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, CB cb, IntPtr l);
 [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
 [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h, int id);
 public static string Children(IntPtr dlg) { var sb = new StringBuilder(); EnumChildWindows(dlg, (h, l) => { var c = new StringBuilder(128); var t = new StringBuilder(128); GetClassName(h, c, 128); GetWindowText(h, t, 128); sb.Append(c.ToString() + ":" + t.ToString() + ";"); return true; }, IntPtr.Zero); return sb.ToString(); }
 public static bool SetEdit(IntPtr dlg, string text) { IntPtr ed = IntPtr.Zero; EnumChildWindows(dlg, (h, l) => { var c = new StringBuilder(128); GetClassName(h, c, 128); if (c.ToString() == "Edit") { SendMessage(h, 0x000C, IntPtr.Zero, text); ed = h; } return true; }, IntPtr.Zero); return ed != IntPtr.Zero; }
 public static bool SetName(IntPtr dlg, string text) { IntPtr c = GetDlgItem(dlg, 1148); if (c == IntPtr.Zero) return false; SendMessage(c, 0x000C, IntPtr.Zero, text); return true; }
 public static bool ClickOk(IntPtr dlg) { IntPtr b = GetDlgItem(dlg, 1); if (b == IntPtr.Zero) return false; SendMessage(b, 0x00F5, IntPtr.Zero, IntPtr.Zero); return true; }
 public static bool ClickCancel(IntPtr dlg) { IntPtr b = GetDlgItem(dlg, 2); if (b == IntPtr.Zero) return false; SendMessage(b, 0x00F5, IntPtr.Zero, IntPtr.Zero); return true; }
 public static IntPtr Find(string title, uint[] pids) { IntPtr found = IntPtr.Zero; EnumWindows((h, l) => { var t = new StringBuilder(256); GetWindowText(h, t, 256); uint p; GetWindowThreadProcessId(h, out p); if (IsWindowVisible(h) && t.ToString() == title && Array.IndexOf(pids, p) >= 0) { found = h; return false; } return true; }, IntPtr.Zero); return found; } }
"@
# only a dialog owned by an electron started from THIS worktree (never the owner's installed Bunny)
$pids = [uint32[]]@(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*qa-5e27b2*' } | ForEach-Object { $_.ProcessId })
$h = [IntPtr]::Zero; for ($i = 0; $i -lt 40 -and $h -eq [IntPtr]::Zero; $i++) { $h = [W]::Find($Title, $pids); if ($h -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 400 } }
if ($h -eq [IntPtr]::Zero) { Write-Output (@{ found = $false; title = $Title } | ConvertTo-Json -Compress); exit 0 }
$w = [Windows.Automation.AutomationElement]::FromHandle($h)
Start-Sleep -Milliseconds 800
$r = $w.Current.BoundingRectangle
$bmp = New-Object System.Drawing.Bitmap([int]$r.Width, [int]$r.Height); $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen([int]$r.X, [int]$r.Y, 0, 0, $bmp.Size); if ($env:QA_DIALOG_SHOTS) { $bmp.Save($Shot) }; $g.Dispose(); $bmp.Dispose()
function ById($id) { $c = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty, $id); return $w.FindFirst('Descendants', $c) }
$result = @{ pid = $w.Current.ProcessId; found = $true; title = $Title; action = $Action; class = $w.Current.ClassName }
if ($Action -eq 'cancel') { $result.win32 = [W]::ClickCancel($h); Start-Sleep -Milliseconds 900; $result.closed = ([W]::Find($Title, $pids) -eq [IntPtr]::Zero); if ($result.closed) { $result.done = 'cancel clicked (win32), dialog closed'; Write-Output ($result | ConvertTo-Json -Compress); exit 0 }; $b = ById '2'; if (-not $b) { $b = $w.FindFirst('Descendants', (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, 'Cancel'))) }; $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); $result.done = 'cancel clicked' }
else {
  if ($Title -eq 'Save as') { & "$PSScriptRoot\w0121-keys.ps1" $h.ToInt64() $Path; $result.done = 'typed with keys, Enter'; Write-Output ($result | ConvertTo-Json -Compress); exit 0 }
  if ([W]::SetName($h, $Path)) { Start-Sleep -Milliseconds 500; $result.ok = [W]::ClickOk($h); $result.done = 'path set in the File name box (win32 1148), default button clicked'; Write-Output ($result | ConvertTo-Json -Compress); exit 0 }
  $e = $null; foreach ($n in 'Folder:', 'File name:') { $e = $w.FindFirst('Descendants', (New-Object Windows.Automation.AndCondition((New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, $n)), (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit))))); if ($e) { break } }
  if (-not $e) { $e = ById '1148' }
  if (-not $e) { $result.children = [W]::Children($h); $result.edit = [W]::SetEdit($h, $Path); Start-Sleep -Milliseconds 600; $bmp2 = New-Object System.Drawing.Bitmap([int]$r.Width, [int]$r.Height); $g2 = [System.Drawing.Graphics]::FromImage($bmp2); $g2.CopyFromScreen([int]$r.X, [int]$r.Y, 0, 0, $bmp2.Size); if ($env:QA_DIALOG_SHOTS) { $bmp2.Save($Shot.Replace('.png','-typed.png')) }; $g2.Dispose(); $bmp2.Dispose(); $result.ok = [W]::ClickOk($h); $result.done = 'path set in the Folder box (win32), Select Folder clicked'; Write-Output ($result | ConvertTo-Json -Compress); exit 0 }
  $e.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($Path); Start-Sleep -Milliseconds 600; $result.edit = $e.Current.AutomationId + ' value now: ' + $e.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value; $bmp2 = New-Object System.Drawing.Bitmap([int]$r.Width, [int]$r.Height); $g2 = [System.Drawing.Graphics]::FromImage($bmp2); $g2.CopyFromScreen([int]$r.X, [int]$r.Y, 0, 0, $bmp2.Size); if ($env:QA_DIALOG_SHOTS) { $bmp2.Save($Shot.Replace('.png','-typed.png')) }; $g2.Dispose(); $bmp2.Dispose()
  $b = ById '1'; $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); $result.done = 'path typed, open clicked'
}
Write-Output ($result | ConvertTo-Json -Compress)
