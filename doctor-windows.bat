@echo off
setlocal
title Elevators System - Doctor
cd /d "%~dp0"

rem ============================================================
rem  v107 — طبيب النظام: فحص وإصلاح ذاتي دون أي حذف للبيانات
rem  يتأكد من الملفات، يفحص سلامة قاعدة البيانات، يعرض النسخ
rem  الاحتياطية، ويصلح ما يمكن إصلاحه تلقائيًا.
rem ============================================================

echo ============================================================
echo   ELEVATORS SYSTEM v108 - SYSTEM DOCTOR
echo   فحص شامل وإصلاح ذاتي — لا يُحذف أي شيء إطلاقًا
echo ============================================================
echo.

set "OK=0" & set "BAD=0"

rem ---- [1] ملفات الحزمة ----
echo [1/6] Checking package files...
if exist "runtime\node.exe" (echo   [OK] runtime\node.exe & set /a OK+=1) else (echo   [MISSING] runtime\node.exe & set /a BAD+=1)
if exist "gateway.js" (echo   [OK] gateway.js — بوابة الأمان & set /a OK+=1) else (echo   [MISSING] gateway.js & set /a BAD+=1)
if exist "enhance.js" (echo   [OK] enhance.js — طبقة التحسينات & set /a OK+=1) else (echo   [MISSING] enhance.js & set /a BAD+=1)
if exist "enhance.css" (echo   [OK] enhance.css — إصلاح العرض & set /a OK+=1) else (echo   [MISSING] enhance.css & set /a BAD+=1)
if exist "db-check.js" (echo   [OK] db-check.js — فحص قاعدة البيانات & set /a OK+=1) else (echo   [MISSING] db-check.js & set /a BAD+=1)
if exist "db-backup.js" (echo   [OK] db-backup.js — النسخ الاحتياطي المتسق & set /a OK+=1) else (echo   [MISSING] db-backup.js & set /a BAD+=1)
if exist "app\server.js" (echo   [OK] app\server.js & set /a OK+=1) else (echo   [MISSING] app\server.js & set /a BAD+=1)
if exist "app\.next\BUILD_ID" (echo   [OK] app\.next — التطبيق المبني & set /a OK+=1) else (echo   [MISSING] app\.next & set /a BAD+=1)
if exist "app\node_modules\next" (echo   [OK] app\node_modules & set /a OK+=1) else (echo   [MISSING] app\node_modules & set /a BAD+=1)

rem ---- [2] قاعدة البيانات ----
echo.
echo [2/6] Checking database...
if exist "db\custom.db" (
  echo   [OK] db\custom.db exists
  set /a DBSIZE=0
  for %%F in ("db\custom.db") do echo   [INFO] Size: %%~zF bytes
) else (
  echo   [MISSING] db\custom.db — will be created from default on next start
)
if exist "db\custom.db.default" (echo   [OK] db\custom.db.default — النسخة الافتراضية موجودة & set /a OK+=1) else (echo   [MISSING] db\custom.db.default & set /a BAD+=1)

rem ---- [3] فحص سلامة قاعدة البيانات ----
echo.
echo [3/6] Database integrity check (PRAGMA quick_check)...
if exist "db\custom.db" (
  "%~dp0runtime\node.exe" --experimental-sqlite "%~dp0db-check.js" "%~dp0db\custom.db"
  echo   (ok = سليمة تمامًا / أي نص آخر = انظر خيار الإصلاح أدناه)
) else (
  echo   Skipped - no database file yet.
)

rem ---- [4] النسخ الاحتياطية ----
echo.
echo [4/6] Backups in db\backups:
if exist "db\backups\*.db" (
  dir /b /o-d "db\backups\*.db" | findstr /r "." | more +29 >NUL
  dir /b /o-d "db\backups\*.db" | findstr /n "^" | findstr "^[1-9]:" 
  echo   (أحدث النسخ أولًا — أحدث 30 نسخة تُحفظ تلقائيًا)
) else (
  echo   No backups yet - they are created automatically on every start and every 6 hours.
)

rem ---- [5] السجلات ----
echo.
echo [5/6] Last log lines (gateway + server):
if exist "logs\gateway.log" (
  echo   --- logs\gateway.log ---
  powershell -NoProfile -Command "Get-Content 'logs\gateway.log' -Tail 6"
) else (
  echo   No gateway log yet.
)
if exist "logs\server-log.txt" (
  echo   --- logs\server-log.txt ---
  powershell -NoProfile -Command "Get-Content 'logs\server-log.txt' -Tail 4"
)

rem ---- [6] الإصلاح ----
echo.
echo [6/6] Repair options:
echo   [R] Restore database from the newest backup  (بياناتك الحالية تُحجَر أولًا ولا تُحذف)
echo   [D] Restore database from default template   (فقط إن لم توجد نسخ احتياطية)
echo   [K] Kill stuck system processes (ports 3000/4310)
echo   [N] None - just finish
choice /c RDKNC /m "Choose an option"
if errorlevel 5 goto :end
if errorlevel 4 goto :kill
if errorlevel 3 goto :restore_default
if errorlevel 2 goto :restore_backup
if errorlevel 1 goto :restore_backup

:restore_backup
echo.
for /f "delims=" %%F in ('dir /b /o-d "db\backups\*.db" 2^>nul') do (
  if not defined NEWEST set "NEWEST=%%F"
)
if not defined NEWEST (
  echo   No backups available - use [D] instead.
) else (
  echo   Restoring from: db\backups\%NEWEST%
  if exist "db\custom.db" (
    for /f "tokens=1-3 delims=/- " %%a in ("%date%") do set "TS=%%c-%%b-%%a"
    set "TS=%TS%-%RANDOM%%RANDOM%"
    copy /y "db\custom.db" "db\custom.db.pre-repair-%RANDOM%%RANDOM%.db" >nul
    echo   Current database quarantined as custom.db.pre-repair-*.db (not deleted)
  )
  copy /y "db\backups\%NEWEST%" "db\custom.db" >nul
  echo   [OK] Restored. Start the system normally now.
)
goto :end

:restore_default
echo.
echo   Restoring default template into db\custom.db...
if exist "db\custom.db" (
  copy /y "db\custom.db" "db\custom.db.pre-repair-%RANDOM%%RANDOM%.db" >nul
  echo   Current database quarantined (not deleted).
)
copy /y "db\custom.db.default" "db\custom.db" >nul
echo   [OK] Restored from default.
goto :end

:kill
echo.
powershell -NoProfile -Command "$ports = @(3000,4310); foreach ($p in $ports) { $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue; if ($c) { $ids = $c | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($proc in $ids) { Stop-Process -Id $proc -Force -ErrorAction SilentlyContinue; Write-Host ('[OK] Ended process on port ' + $p) } } }"
goto :end

:end
echo.
echo Summary: OK=%OK%  Missing=%BAD%
echo Run start-windows.bat to launch the system.
echo.
pause
endlocal
