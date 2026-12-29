@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0mt5\Setup-MT5-Folder.ps1"
set "TELEGRAM_COPIER_SETUP_EXIT=%ERRORLEVEL%"
echo(
pause
exit /b %TELEGRAM_COPIER_SETUP_EXIT%
