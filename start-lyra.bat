@echo off
setlocal
title Lyra
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js 22.5 or newer is required to run Lyra.
  echo   Install it from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -p "process.versions.node"') do set "NODE_VERSION=%%v"
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)"
if errorlevel 1 (
  echo.
  echo   Lyra needs Node.js 22.5 or newer for the built-in SQLite module.
  echo   This machine has Node %NODE_VERSION%.
  echo.
  pause
  exit /b 1
)

if not defined PORT set "PORT=4322"

echo.
echo   Starting Lyra on http://localhost:%PORT%
echo   Press Ctrl+C to stop the server.
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:%PORT%'"
node server\server.mjs

echo.
echo   Lyra has stopped.
pause
