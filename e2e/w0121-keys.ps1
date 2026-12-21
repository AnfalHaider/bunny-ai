# Types a path into the focused file-name box of a native dialog and presses Enter. Used for Save as, whose box ignores WM_SETTEXT.
param([long]$Handle, [string]$Path)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Name K -Namespace U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);'
[void][U.K]::SetForegroundWindow([IntPtr]$Handle)
Start-Sleep -Milliseconds 700
[System.Windows.Forms.SendKeys]::SendWait('^a')
[System.Windows.Forms.SendKeys]::SendWait($Path)
Start-Sleep -Milliseconds 400
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
