@echo off
title Elevators System - Gateway
rem v107: this now runs the SECURITY GATEWAY (gateway.js) which:
rem   - requires username/password login (with lockout + audit)
rem   - watches the app server and restarts it automatically if it stops
rem   - protects the database (integrity check + auto-backup + self-repair)
rem   - adds the enhancement layer (collapsible nav, dark-mode repair,
rem     deepened smart assistant, elevator cards, payroll printing, exports)
rem The gateway itself launches app\server.js on an internal port (4310).
rem It uses the bundled Node.js runtime - nothing is installed on this PC.
rem v91: when launched by run-server-hidden.vbs (ELV_HIDDEN=1) the window is
rem already hidden - run the gateway and append output to logs\gateway.log.
rem When run directly by the user, keep the visible window for live errors.
if defined ELV_HIDDEN goto :hidden
cd /d "%~dp0"
if not exist "%~dp0logs" mkdir "%~dp0logs"
"%~dp0runtime\node.exe" gateway.js
goto :after
:hidden
cd /d "%~dp0"
if not exist "%~dp0logs" mkdir "%~dp0logs"
"%~dp0runtime\node.exe" gateway.js >> "%~dp0logs\gateway-run.log" 2>&1
:after
echo.
echo The gateway has stopped. You can close this window.
echo For diagnosis open logs\gateway.log and logs\gateway-audit.log
pause
