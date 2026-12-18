@echo off
setlocal EnableExtensions
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js LTS is required. Install it from https://nodejs.org/ and run this launcher again.
  pause
  exit /b 1
)

if not defined LOCALAPPDATA set "LOCALAPPDATA=%USERPROFILE%\AppData\Local"
set "FLOOR_AGENT_DIR=%LOCALAPPDATA%\RERAISE\FloorPrintAgent"
set "FLOOR_AGENT_LOG_DIR=%FLOOR_AGENT_DIR%\logs"
if not exist "%FLOOR_AGENT_LOG_DIR%" mkdir "%FLOOR_AGENT_LOG_DIR%" >nul 2>nul
if errorlevel 1 (
  echo Cannot create the private Floor Print Agent log directory.
  pause
  exit /b 1
)
set "FLOOR_AGENT_LOG=%FLOOR_AGENT_LOG_DIR%\agent.log"
set "FLOOR_PRINT_STATE_DIR=%FLOOR_AGENT_DIR%"

rem Verify the native Sharp module, not just its package.json marker.
node -e "const sharp=require('sharp'); if(typeof sharp!=='function') process.exit(1)" >nul 2>nul
if errorlevel 1 (
  echo Installing the platform-specific optional Sharp binary needed by ticket rendering...
  call npm install --no-save --include=optional --no-audit --no-fund sharp
  if errorlevel 1 (
    echo Sharp installation failed. The agent will not start and no print job was sent.
    echo [%DATE% %TIME%] INSTALL_FAILED sharp installation>>"%FLOOR_AGENT_LOG%"
    pause
    exit /b 1
  )
  node -e "const sharp=require('sharp'); if(typeof sharp!=='function') process.exit(1)" >nul 2>nul
  if errorlevel 1 (
    echo Sharp is still unavailable for this Windows Node.js architecture.
    echo No print job was sent. See "%FLOOR_AGENT_LOG%" for prior failures.
    echo [%DATE% %TIME%] INSTALL_FAILED sharp module verification>>"%FLOOR_AGENT_LOG%"
    pause
    exit /b 1
  )
)

set "FLOOR_PRINT_MODE=spooler"
set "FLOOR_PRINT_AGENT_PORT=3917"
set "FLOOR_PRINT_MEDIA_MODE=continuous"
set "FLOOR_PRINT_WIDTH_MM=80"
set "FLOOR_PRINT_HEIGHT_MM=70"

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
echo Diagnostic stderr is appended to "%FLOOR_AGENT_LOG%".
echo Press Ctrl+C to stop the agent.
echo.
echo [%DATE% %TIME%] START mode=spooler media=continuous width_mm=80 height_mm=70>>"%FLOOR_AGENT_LOG%"
node --trace-uncaught scripts\floor-print-agent.mjs 2>>"%FLOOR_AGENT_LOG%"
set "AGENT_EXIT=%ERRORLEVEL%"
echo [%DATE% %TIME%] EXIT code=%AGENT_EXIT%>>"%FLOOR_AGENT_LOG%"
if not "%AGENT_EXIT%"=="0" (
  echo.
  echo Print Agent stopped with code %AGENT_EXIT%. No automatic restart or print retry was run.
  echo Diagnostic log: "%FLOOR_AGENT_LOG%"
  pause
  exit /b %AGENT_EXIT%
)
