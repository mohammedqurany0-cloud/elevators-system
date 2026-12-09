@echo off
setlocal
title Elevators System
cd /d "%~dp0"

rem ==== v91: silent launch - no black window at all ====
rem If started directly (double-click / old shortcut), hand over to the
rem silent chain (start-silent.vbs hides every console window) and quit
rem this visible window immediately. When ELV_SILENT is already defined
rem we are inside the hidden chain and continue normally.
if not defined ELV_SILENT (
  start "" wscript.exe "%~dp0start-silent.vbs"
  exit /b 0
)

rem ==== Fully self-contained start: bundled Node.js + prebuilt app + ready DB ====
rem No Node.js installation, no internet and no build are ever needed.
rem v107: the SECURITY GATEWAY starts first (login + protection + self-repair),
rem and it launches the app server internally on port 4310 automatically.

if not exist "runtime\node.exe" goto :noruntime
if not exist "gateway.js" goto :nogateway
if not exist "app\server.js" goto :noapp
if not exist "db\custom.db.default" goto :nodb

rem ---- Database: create local copy on first start, then keep your data forever ----
if not exist "db\custom.db" copy /y "db\custom.db.default" "db\custom.db" >nul

rem ---- Absolute database path (forward slashes) - works from any folder or drive ----
set "DBFILE=%~dp0db\custom.db"
set "DBFILE=%DBFILE:\=/%"
> "%~dp0app\.env" echo DATABASE_URL=file:%DBFILE%
set "DATABASE_URL=file:%DBFILE%"
if not defined PORT set "PORT=3000"
set "HOSTNAME=0.0.0.0"

rem ---- Already running? Just open the app window ----
curl.exe -s -o NUL -m 2 http://127.0.0.1:3000/gw/health >NUL 2>NUL
if not errorlevel 1 goto :alreadyrunning

echo [1/3] Starting the system with the security gateway...
rem v91: the gateway runs fully hidden via run-server-hidden.vbs (no black window)
rem v107: the gateway requires username/password login (default admin/admin123),
rem       watches the server, auto-restarts it, and shields the database.
start "" wscript.exe "%~dp0run-server-hidden.vbs"

echo [2/3] Waiting for the gateway - a few seconds on every start...
set /a TRIES=0
:waitloop
ping -n 3 127.0.0.1 >NUL
curl.exe -s -o NUL -m 2 http://127.0.0.1:3000/gw/health >NUL 2>NUL
if not errorlevel 1 goto :openapp
set /a TRIES+=1
if %TRIES% lss 30 goto :waitloop
goto :startfail

:openapp
echo [3/3] Opening the system window...
rem v92: every browser launch carries --disable-gpu - prevents GPU-rendering black screens
rem in some WebView/GPU driver combinations on Windows.
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :running
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :running
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :running
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :running
)
start "" http://localhost:3000

:running
echo.
echo ============================================================
echo   ELEVATORS SYSTEM v108 IS RUNNING
echo.
echo   The login window will open - enter username and password.
echo   Default administrator: admin / admin123
echo   (Change it immediately from Settings and Users.)
echo.
echo   The gateway now protects your system:
echo   - Mandatory login with account lockout and audit log
	echo   - Automatic server restart if anything stops
	echo   - Database shield: integrity check + auto-backup + self-repair
	echo   - New tools: collapsible menu (open all / close all),
	echo     dark-mode repair, deepened smart assistant, elevator
	echo     cards with unified fetch, payroll printing, CSV exports
	echo.
	echo   Server output is logged to logs\gateway.log
	echo   Security events are logged to logs\gateway-audit.log
	echo   To stop completely: run stop-windows.bat
	echo   For diagnosis and repair: run doctor-windows.bat
	echo ============================================================
	timeout /t 6 >nul
goto :end

:alreadyrunning
echo The system is already running - opening its window...
goto :openapp

:noruntime
echo.
echo [ERROR] runtime\node.exe is missing from the package folder.
echo         The package was not fully extracted.
echo         Extract the whole package again and run this file.
pause
goto :end

:nogateway
echo.
echo [ERROR] gateway.js is missing from the package folder.
echo         The package was not fully extracted.
echo         Extract the whole package again and run this file.
pause
goto :end

:noapp
echo.
echo [ERROR] app\server.js is missing from the package folder.
echo         The package was not fully extracted.
echo         Extract the whole package again and run this file.
pause
goto :end

:nodb
echo.
echo [ERROR] db\custom.db.default is missing from the package folder.
echo         The package was not fully extracted.
echo         Extract the whole package again and run this file.
pause
goto :end

:startfail
echo.
echo [ERROR] The gateway did not start in time.
echo         Check logs\gateway.log and logs\gateway-run.log for the cause,
echo         then run start-windows.bat again.
echo         For automatic diagnosis run doctor-windows.bat
pause
goto :end

:end
endlocal
