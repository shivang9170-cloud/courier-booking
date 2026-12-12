@echo off
title TANOVIX EPR - Demo
color 0A

echo.
echo  ========================================
echo   TANOVIX EPR - Courier Booking Demo
echo  ========================================
echo.

set NODE_ENV=production
set PORT=4002
set DB_NAME=courier_demo
set DB_SERVER=localhost
set DB_INSTANCE=SQLEXPRESS

REM Check for portable node.exe first, then system PATH
if exist "%~dp0node.exe" (
    set "NODE=%~dp0node.exe"
) else (
    where node >nul 2>nul
    if errorlevel 1 (
        echo  ERROR: Node.js not found.
        echo  Please install Node.js or place node.exe in this folder.
        echo.
        pause
        exit /b 1
    )
    set "NODE=node"
)

cd /d "%~dp0server"

REM Install dependencies if node_modules is missing
if not exist "node_modules" (
    echo  Installing dependencies... This may take a minute.
    call npm install --production --ignore-scripts 2>nul
    if errorlevel 1 (
        echo  npm install failed. Make sure npm is available.
        pause
        exit /b 1
    )
    echo  Done.
    echo.
)

echo  Starting server...
echo.

REM Run the demo server (foreground so the window stays open)
"%NODE%" src/demo-server.js

REM If it exits, pause so the user sees the message
echo.
echo  Server stopped.
pause
