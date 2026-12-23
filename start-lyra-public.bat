@echo off
setlocal
title Lyra - public server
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

where ssh >nul 2>nul
if errorlevel 1 (
  echo.
  echo   OpenSSH is required for the public tunnel.
  echo   Settings ^> Apps ^> Optional features ^> Add a feature ^> OpenSSH Client.
  echo.
  pause
  exit /b 1
)

echo.
echo   Starting Lyra in public mode.
echo   The public URL will appear here and in data\public-url.txt.
echo   Keep this window open while people are connected.
echo.

node scripts\public.mjs
if errorlevel 1 pause
