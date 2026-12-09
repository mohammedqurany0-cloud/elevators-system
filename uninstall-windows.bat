@echo off
setlocal
title Elevators System - Uninstall
cd /d "%~dp0"

rem ==== إزالة النظام من هذا الجهاز ====
rem 1) يوقف الخادم وكل العمليات المرتبطة به
rem 2) يحذف اختصارات سطح المكتب وقائمة ابدأ
rem 3) يسأل المستخدم عن حذف مجلد البرنامج نفسه مع قاعدة بياناته
rem    (الافتراضي: الاحتفاظ بالمجلد حتى لا تضيع البيانات — الحذف يدوي عند الطلب)

echo.
echo ============================================================
echo   UNINSTALL ELEVATORS SYSTEM
echo ============================================================
echo.

echo [1/3] Stopping the system completely...
call "%~dp0stop-windows.bat" >NUL 2>NUL
ping -n 3 127.0.0.1 >NUL

echo [2/3] Removing shortcuts...
set "DESKTOP=%USERPROFILE%\Desktop"
set "STARTMENU=%APPDATA%\Microsoft\Windows\Start Menu\Programs"

if exist "%DESKTOP%\Elevators System.lnk" del /f /q "%DESKTOP%\Elevators System.lnk"
if exist "%DESKTOP%\نظام المصاعد.lnk" del /f /q "%DESKTOP%\نظام المصاعد.lnk"
if exist "%STARTMENU%\Elevators System" rmdir /s /q "%STARTMENU%\Elevators System"
if exist "%STARTMENU%\Elevators System.lnk" del /f /q "%STARTMENU%\Elevators System.lnk"

echo [3/3] Program folder...
echo.
echo   The uninstaller does NOT delete the program folder by default,
echo   so your database (db\custom.db) and backups stay safe.
echo   Folder location:
echo     %~dp0
echo.
echo   To remove everything including your data, close this window
echo   and delete the whole folder manually from Windows Explorer.
echo.
choice /C YN /N /M "Keep the folder with data (recommended)? [Y/N]: "
if errorlevel 2 (
  echo.
  echo Deleting the program folder INCLUDING data...
  cd /d "%TEMP%"
  rd /s /q "%~dp0"
  echo Done.
) else (
  echo.
  echo Folder kept. Stop is complete - shortcuts were removed.
)
timeout /t 3 >nul
endlocal
