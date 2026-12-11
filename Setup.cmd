@echo off
rem Sets up Gamemaster on this computer. Safe to run again (for example after getting new code).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
echo.
pause
