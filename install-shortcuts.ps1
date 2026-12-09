# Elevators Accounting System - shortcuts + network info (installer helper)
$ErrorActionPreference = "Stop"
try {
    $root = Split-Path -Parent $MyInvocation.MyCommand.Path
    $exe  = Join-Path $root "Elevators-System.exe"
    $bat  = Join-Path $root "start-windows.bat"
    $stop = Join-Path $root "stop-windows.bat"
    $icon = Join-Path $root "icon.ico"

    if (Test-Path $exe) { $target = $exe } else { $target = $bat }

    $ws = New-Object -ComObject WScript.Shell

    $name = "نظام المصاعد"
    $iconLoc = $null
    if (Test-Path $icon) { $iconLoc = (Join-Path $root "icon.ico") + ",0" }

    $desktop = [Environment]::GetFolderPath("Desktop")
    $lnk = $ws.CreateShortcut((Join-Path $desktop ($name + ".lnk")))
    $lnk.TargetPath = $target
    $lnk.WorkingDirectory = $root
    if ($iconLoc) { $lnk.IconLocation = $iconLoc }
    $lnk.Save()
    Write-Host "  [OK] Desktop icon created: $name"

    $progs = [Environment]::GetFolderPath("Programs")
    $lnk2 = $ws.CreateShortcut((Join-Path $progs ($name + ".lnk")))
    $lnk2.TargetPath = $target
    $lnk2.WorkingDirectory = $root
    if ($iconLoc) { $lnk2.IconLocation = $iconLoc }
    $lnk2.Save()
    Write-Host "  [OK] Start menu icon created: $name"

    $stopName = "ايقاف نظام المصاعد"
    $lnk3 = $ws.CreateShortcut((Join-Path $progs ($stopName + ".lnk")))
    $lnk3.TargetPath = $stop
    $lnk3.WorkingDirectory = $root
    if ($iconLoc) { $lnk3.IconLocation = $iconLoc }
    $lnk3.Save()
    Write-Host "  [OK] Start menu shortcut created: $stopName"

    $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
        Select-Object -First 1).IPAddress
    if ($ip) {
        Write-Host "  [OK] Network address of this PC: $ip"
        Write-Host "       QR emergency codes work on the local Wi-Fi via this address."
        Write-Host "       Later, other PCs can open the system at: http://$ip`:3000"
    } else {
        Write-Host "  [INFO] No network address found now - QR codes need the Wi-Fi router connected."
    }
    exit 0
} catch {
    Write-Host "  Shortcut/network step failed: $($_.Exception.Message)"
    Write-Host "  The system itself is installed - you can start it with start-windows.bat"
    exit 1
}
