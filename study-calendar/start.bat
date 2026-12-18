@echo off
setlocal
cd /d "%~dp0"

curl --silent --fail --max-time 1 "http://127.0.0.1:4173/" >nul 2>nul
if not errorlevel 1 (
  echo Study Calendar is already running. Opening the page.
  start "" "http://localhost:4173/"
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js and double-click start.bat again.
  pause
  exit /b 1
)

echo Starting Study Calendar...
start "" /b node server.mjs

for /l %%i in (1,1,15) do (
  curl --silent --fail --max-time 1 "http://127.0.0.1:4173/" >nul 2>nul
  if not errorlevel 1 goto app_ready
  timeout /t 1 /nobreak >nul
)

echo Study Calendar did not start. Check the message above.
pause
exit /b 1

:app_ready
echo Study Calendar is running. Opening http://localhost:4173/
start "" "http://localhost:4173/"
echo.
echo Keep this window open. Press Ctrl+C to stop the local server.
pause >nul
