@echo off
setlocal
set "BRAVE_EXE=%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%BRAVE_EXE%" set "BRAVE_EXE=%LocalAppData%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%BRAVE_EXE%" set "BRAVE_EXE=%ProgramFiles(x86)%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%BRAVE_EXE%" (
    echo Brave could not be found in its standard installation locations.
    pause
    exit /b 1
)
tasklist /FI "IMAGENAME eq brave.exe" /NH | find /I "brave.exe" >nul
if not errorlevel 1 (
    echo Brave is already running.
    echo If it was started with the background launcher, continue using it.
    echo Otherwise use Brave's Exit menu, then run this launcher again.
    pause
    exit /b 1
)
start "" "%BRAVE_EXE%" --disable-background-timer-throttling --restore-last-session
