@echo off
rem Starts Gamemaster on this computer and opens it in your browser. Keep this window open while you play.
title Gamemaster
cd /d "%~dp0"
if not exist "dist\gamemaster.html" (
  echo Gamemaster isn't built yet. Double-click Setup.cmd first.
  pause
  exit /b 1
)
node tools\serve.mjs --open
if errorlevel 1 pause
