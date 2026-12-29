@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0mt5\Start-MT5.ps1"
if errorlevel 1 pause
