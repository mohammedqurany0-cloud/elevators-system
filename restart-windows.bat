@echo off
setlocal
title Elevators System - Restart
cd /d "%~dp0"

rem ==== v85: إيقاف كامل ثم تشغيل نظيف — يعالج أي تعليق أو ذاكرة مزدحمة ====
rem يستدعي stop-windows.bat أولاً للتأكد من قتل كل عمليات الخادم،
rem ثم يشغّل البرنامج من جديد عبر سلسلة الإطلاق الصامت نفسها.

echo Stopping any running instance...
call "%~dp0stop-windows.bat" >NUL 2>NUL

rem احترام مهلة قصيرة حتى تتحرر المنفذ وملفات قاعدة البيانات
ping -n 4 127.0.0.1 >NUL

echo Starting the system again...
if not defined ELV_SILENT (
  start "" wscript.exe "%~dp0start-silent.vbs"
  exit /b 0
)

rem داخل السلسلة المخفية: تشغيل مباشر كما في start-windows.bat
if not exist "runtime\node.exe" goto :noruntime
if not exist "app\server.js" goto :noapp
if not exist "db\custom.db.default" goto :nodb

if not exist "db\custom.db" copy /y "db\custom.db.default" "db\custom.db" >nul

set "DBFILE=%~dp0db\custom.db"
set "DBFILE=%DBFILE:\=/%"
> "%~dp0app\.env" echo DATABASE_URL=file:%DBFILE%
set "DATABASE_URL=file:%DBFILE%"
set "PORT=3000"
set "HOSTNAME=0.0.0.0"

rem v92: الخادم يعمل مخفيًا تمامًا وبلا أي نافذة سوداء
start "" wscript.exe "%~dp0run-server-hidden.vbs"

echo Waiting for the server...
set /a TRIES=0
:waitloop
ping -n 3 127.0.0.1 >NUL
curl.exe -s -o NUL -m 2 http://127.0.0.1:3000/ >NUL 2>NUL
if not errorlevel 1 goto :openapp
set /a TRIES+=1
if %TRIES% lss 30 goto :waitloop
echo.
echo [ERROR] The server did not start in time.
echo         Check logs\server-log.txt for the cause, then run start-windows.bat again.
pause
goto :end

:openapp
echo Opening the system window...
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :done
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :done
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :done
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --disable-gpu --no-first-run
  goto :done
)
start "" http://localhost:3000

:done
echo.
echo ============================================================
echo   ELEVATORS SYSTEM RESTARTED
echo   The server runs fully hidden and the system window is open.
echo   Log file: logs\server-log.txt
echo ============================================================
timeout /t 4 >nul
goto :end

:noruntime
echo [ERROR] runtime\node.exe is missing - extract the whole package again.
pause
goto :end

:noapp
echo [ERROR] app\server.js is missing - extract the whole package again.
pause
goto :end

:nodb
echo [ERROR] db\custom.db.default is missing - extract the whole package again.
pause
goto :end

:end
endlocal
