@echo off
setlocal
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js LTS is required. Install it from https://nodejs.org/ and run this launcher again.
  pause
  exit /b 1
)

if not exist "node_modules\sharp\package.json" (
  echo First run: install the project dependencies required by the ticket renderer.
  choice /C YN /M "Run npm ci now"
  if errorlevel 2 exit /b 1
  call npm ci
  if errorlevel 1 (
    echo Dependency installation failed. No print job was sent.
    pause
    exit /b 1
  )
)

set "FLOOR_PRINT_MODE=spooler"
set "FLOOR_PRINT_AGENT_PORT=3917"
set "FLOOR_PRINT_MEDIA_MODE=continuous"
set "FLOOR_PRINT_WIDTH_MM=80"
set "FLOOR_PRINT_HEIGHT_MM=70"
if not defined LOCALAPPDATA set "LOCALAPPDATA=%USERPROFILE%\AppData\Local"
set "FLOOR_PRINT_STATE_DIR=%LOCALAPPDATA%\RERAISE\FloorPrintAgent"

echo.
echo Enter the exact RERAISE Front Desk origin shown in the browser.
echo Current club LAN default: http://192.168.2.165:3042
set /p "FLOOR_PRINT_ALLOWED_ORIGINS=Front Desk origin [Enter keeps default]: "
if not defined FLOOR_PRINT_ALLOWED_ORIGINS set "FLOOR_PRINT_ALLOWED_ORIGINS=http://192.168.2.165:3042"

echo.
echo Windows spooler mode. Continuous 80 x 70 mm. Automatic printing is OFF.
echo This process listens only on this computer at 127.0.0.1:3917.
echo Check the XP-365B queue before any manual send. Do not start a second agent.
echo Pair only from the authorized synthetic Front Desk browser.
echo Press Ctrl+C to stop the agent.
echo.
node scripts\floor-print-agent.mjs
if errorlevel 1 echo Agent stopped with an error. No automatic retry is performed.
pause
