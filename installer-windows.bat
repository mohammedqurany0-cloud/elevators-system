@echo off
setlocal
title Elevators System - Installer
cd /d "%~dp0"

set "LOGFILE=%~dp0install-log.txt"

echo ============================================================
echo   ELEVATORS SYSTEM v108 - ONE TIME INSTALLER
echo.
echo   This version is fully self-contained:
echo     - no Node.js installation needed
echo     - no internet needed
echo     - no building - the app is ready to run
echo   v107 adds: security gateway login + account lockout + audit,
echo   auto-restart supervisor, database shield with auto-backup,
echo   collapsible menu, dark-mode repair, deepened smart assistant,
echo   elevator cards, payroll printing and CSV exports.
echo ============================================================
echo.

> "%LOGFILE%" echo ===== Elevators System - install log =====
>>"%LOGFILE%" echo Started: %date% %time%
>>"%LOGFILE%" echo Folder:  %~dp0
>>"%LOGFILE%" echo User:    %USERNAME%
>>"%LOGFILE%" echo.

if not exist "runtime\node.exe" goto :noruntime
if not exist "gateway.js" goto :nogateway
if not exist "enhance.js" goto :nogateway
if not exist "db-check.js" goto :nogateway
if not exist "db-backup.js" goto :nogateway
if not exist "app\server.js" goto :noapp
if not exist "db\custom.db.default" goto :nodb
>>"%LOGFILE%" echo Package check: runtime + gateway + app + database = OK

rem ---- [1/5] Remove leftovers of older versions (source layout) ----
echo [1/5] Cleaning older version leftovers (if any)...
if exist "node_modules" rmdir /s /q "node_modules"
if exist ".next" rmdir /s /q ".next"
if exist "src" rmdir /s /q "src"
if exist "prisma" rmdir /s /q "prisma"
for %%F in (package.json package-lock.json next.config.ts tsconfig.json postcss.config.mjs tailwind.config.ts components.json eslint.config.mjs .npmrc .env dev.log) do (
  if exist "%%F" del /q "%%F"
)
echo       Done. (Your database db\custom.db and db\backups are never touched.)
>>"%LOGFILE%" echo [1/5] Old leftovers cleaned

rem ---- [2/5] Database ----
echo [2/5] Preparing the database...
if not exist "db\custom.db" copy /y "db\custom.db.default" "db\custom.db" >nul
echo       [OK] Data is saved locally and permanently in the db folder.
>>"%LOGFILE%" echo [2/5] Database ready (db\custom.db)

rem ---- [3/5] Shortcuts ----
echo [3/5] Creating desktop and Start menu icons...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-shortcuts.ps1"
if errorlevel 1 (
  echo       [WARNING] Icon creation failed - you can still start the
  echo       system any time by double-clicking start-windows.bat
  >>"%LOGFILE%" echo [3/5] WARNING: shortcut creation failed
) else (
  >>"%LOGFILE%" echo [3/5] Desktop + Start menu icons created
)

rem ---- [4/5] Firewall rule for future multi-PC use ----
echo [4/5] Firewall rule for future multi-PC use...
netsh advfirewall firewall delete rule name="Elevators System Port 3000" >nul 2>nul
netsh advfirewall firewall add rule name="Elevators System Port 3000" dir=in action=allow protocol=TCP localport=3000 >nul 2>nul
if errorlevel 1 (
  echo       Skipped - needs administrator rights. Only needed later if
  echo       other PCs will connect. The system works fine without it.
  >>"%LOGFILE%" echo [4/5] Firewall rule skipped (no admin rights - optional)
) else (
  echo       [OK] Other PCs on the same network will be able to connect.
  >>"%LOGFILE%" echo [4/5] Firewall rule added
)

rem ---- [5/5] First start ----
rem v65 FIX: the first start now uses the SILENT launcher (start-silent.vbs),
rem so NO black window and no "system is running" console ever appears.
echo [5/5] Starting the system for the first time (silently)...
>>"%LOGFILE%" echo [5/5] First start (silent launcher)
if exist "%~dp0start-silent.vbs" (
  start "" wscript.exe "%~dp0start-silent.vbs"
  >>"%LOGFILE%" echo RESULT: silent launcher started - the system window opens when ready
) else (
  set "ELV_SILENT=1"
  call "%~dp0start-windows.bat"
  if errorlevel 1 (
    >>"%LOGFILE%" echo RESULT: the system start reported a problem - see above
    echo.
    echo [ERROR] The system did not start correctly. Read the red
    echo         ERROR lines above. Try again later, and if the
    echo         problem continues send a photo of this window.
    >>"%LOGFILE%" echo ===== INSTALL FINISHED WITH START PROBLEM: %date% %time% =====
    echo.
    echo Press any key to close this window...
    pause >nul
    endlocal
    exit /b 1
  )
)

echo.
echo ============================================================
echo   INSTALLATION COMPLETE
echo.
echo   From tomorrow, start it from the desktop icon:
echo     Elevators System
echo.
echo   The gateway and server run silently in the background -
echo   there is no black window to keep open or minimize anymore.
echo.
echo   v107 SECURITY: every browser session asks for username and
	echo   password first. Default accounts - change passwords inside
	echo   the app immediately (Settings and Users):
	echo     admin       / admin123
	echo     accountant  / accountant123
	echo     tech        / tech123
	echo.
	echo   For diagnosis or repair any time: doctor-windows.bat
	echo.
	echo   To stop the system: run stop-windows.bat   (or the shortcut
	echo   named "Stop Elevators System" in the Start menu)
	echo.
	echo   To remove the system completely later (your data is kept
	echo   and moved safely): use the uninstall shortcut named
	echo   "Uninstall Elevators System" in the Start menu
	echo ============================================================
>>"%LOGFILE%" echo RESULT: INSTALLATION COMPLETE
>>"%LOGFILE%" echo ===== INSTALL FINISHED OK: %date% %time% =====
echo.
echo Log saved to install-log.txt
echo Press any key to close this window...
pause >nul
endlocal
exit /b 0

:nogateway
echo.
echo [ERROR] gateway.js / enhance.js / db-check.js is missing - the
echo         package was not fully extracted. Extract the whole
echo         package again, then run installer-windows.bat again.
>>"%LOGFILE%" echo RESULT: ERROR gateway files missing (bad extraction or antivirus)
>>"%LOGFILE%" echo ===== INSTALL FINISHED WITH ERROR: %date% %time% =====
echo.
echo Press any key to close this window...
pause >nul
endlocal
exit /b 1

:noruntime
echo.
echo [ERROR] runtime\node.exe is missing - the package was not fully
echo         extracted. Extract the whole package again, then run
echo         installer-windows.bat again.
>>"%LOGFILE%" echo RESULT: ERROR runtime\node.exe missing (bad extraction or antivirus)
>>"%LOGFILE%" echo ===== INSTALL FINISHED WITH ERROR: %date% %time% =====
echo.
echo Press any key to close this window...
pause >nul
endlocal
exit /b 1

:noapp
echo.
echo [ERROR] app\server.js is missing - the package was not fully
echo         extracted. Extract the whole package again, then run
echo         installer-windows.bat again.
>>"%LOGFILE%" echo RESULT: ERROR app\server.js missing (bad extraction or antivirus)
>>"%LOGFILE%" echo ===== INSTALL FINISHED WITH ERROR: %date% %time% =====
echo.
echo Press any key to close this window...
pause >nul
endlocal
exit /b 1

:nodb
echo.
echo [ERROR] db\custom.db.default is missing - the package was not
echo         fully extracted. Extract the whole package again, then
echo         run installer-windows.bat again.
>>"%LOGFILE%" echo RESULT: ERROR db\custom.db.default missing (bad extraction or antivirus)
>>"%LOGFILE%" echo ===== INSTALL FINISHED WITH ERROR: %date% %time% =====
echo.
echo Press any key to close this window...
pause >nul
endlocal
exit /b 1
