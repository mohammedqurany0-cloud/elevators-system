@echo off
setlocal
title Elevators System - Stop
echo Stopping Elevators System (gateway + internal server)...
rem v107: stop BOTH the gateway (port 3000) and the internal app server (port 4310)
powershell -NoProfile -Command "$ports = @(3000,4310); $stopped = @(); foreach ($p in $ports) { $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue; if ($c) { $ids = $c | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($proc in $ids) { Stop-Process -Id $proc -Force -ErrorAction SilentlyContinue }; $stopped += $p } }; if ($stopped.Count -gt 0) { Write-Host ('[OK] Stopped listeners on ports: ' + ($stopped -join ', ')) } else { Write-Host '[INFO] Nothing listening.' }"
rem safety net: end any bundled-node processes running gateway.js or the internal server
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*gateway.js*' -or ($_.CommandLine -like '*server.js*' -and $_.CommandLine -like '*app*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host ('[OK] Ended process ' + $_.ProcessId) }"
echo Done.
echo.
pause
endlocal
