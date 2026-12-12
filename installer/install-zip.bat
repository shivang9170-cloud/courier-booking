@echo off
title TANOVIX EPR - Installer
color 0A

echo.
echo  ========================================
echo   TANOVIX EPR - Courier Booking Setup
echo  ========================================
echo.

REM Work from the folder where this BAT lives
cd /d "%~dp0"

set "INSTALL_DIR=C:\TanovixEPR"
echo  Installing to: %INSTALL_DIR%
echo.

REM ---- STEP 1: Install SQL Server Express if not found ----
echo  [1/5] Checking SQL Server Express...
sc query MSSQL$SQLEXPRESS >nul 2>nul
if errorlevel 1 (
    echo        Not found!
    echo.
    if exist "%~dp0SQL2022-SSEI-Expr.exe" (
        echo        Installing SQL Server 2022 Express...
        echo        Select "Basic" installation and follow prompts.
        echo.
        start /wait "" "%~dp0SQL2022-SSEI-Expr.exe"
        echo.
        net start MSSQL$SQLEXPRESS 2>nul
        echo        SQL Server installed.
    ) else (
        echo        ERROR: SQL2022-SSEI-Expr.exe not found in this folder!
        echo        Download from: https://www.microsoft.com/en-us/sql-server/sql-server-downloads
        pause
        exit /b 1
    )
) else (
    echo        SQL Server Express found.
)
echo.

REM ---- STEP 2: Install Node.js if not found ----
echo  [2/5] Checking Node.js...
where node >nul 2>nul
if errorlevel 1 (
    if exist "%~dp0node-v20.18.1-x64.msi" (
        echo        Not found. Installing Node.js...
        msiexec /i "%~dp0node-v20.18.1-x64.msi" /qn /norestart
        if errorlevel 1 (
            echo        Silent install failed, opening installer...
            msiexec /i "%~dp0node-v20.18.1-x64.msi"
        )
        set "PATH=%PATH%;C:\Program Files\nodejs"
        echo        Node.js installed.
    ) else (
        echo        ERROR: node-v20.18.1-x64.msi not found in this folder!
        echo        Download from: https://nodejs.org
        pause
        exit /b 1
    )
) else (
    echo        Node.js found.
)
echo.

REM ---- STEP 3: Extract application files ----
echo  [3/5] Extracting application...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
powershell -Command "Expand-Archive -Path '%~dp0courier-booking-demo.zip' -DestinationPath '%INSTALL_DIR%' -Force"
if errorlevel 1 (
    echo  ERROR: Extract failed.
    pause
    exit /b 1
)
echo        Done.
echo.

REM ---- STEP 4: Install npm dependencies ----
echo  [4/5] Installing dependencies (1-2 min)...
cd /d "%INSTALL_DIR%\server"
if not exist "node_modules" (
    call npm install --production --ignore-scripts 2>nul
    if errorlevel 1 (
        call npm install --production 2>nul
    )
)
echo        Done.
echo.

REM ---- STEP 5: Setup database ----
echo  [5/5] Creating demo database...
cd /d "%INSTALL_DIR%"
powershell -ExecutionPolicy Bypass -File "%INSTALL_DIR%\setup-demo-db.ps1" -Server "localhost\SQLEXPRESS" -Database "courier_demo"
echo.

REM ---- Desktop shortcut ----
powershell -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut([Environment]::GetFolderPath('Desktop') + '\Tanovix EPR Demo.lnk'); $s.TargetPath = '%INSTALL_DIR%\demo-launcher.bat'; $s.WorkingDirectory = '%INSTALL_DIR%'; $s.IconLocation = 'shell32.dll,21'; $s.Description = 'Launch Tanovix EPR Demo'; $s.Save()"

echo  ========================================
echo   SETUP COMPLETE!
echo  ========================================
echo.
echo  Desktop shortcut: "Tanovix EPR Demo"
echo  Login: admin / admin123
echo.
set /p LAUNCH="  Launch now? (Y/N): "
if /i "%LAUNCH%"=="Y" start "" "%INSTALL_DIR%\demo-launcher.bat"
echo.
pause
