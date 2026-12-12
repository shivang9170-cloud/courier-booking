@echo off
title TANOVIX EPR - Installer
color 0A

echo.
echo  ========================================
echo   TANOVIX EPR - Courier Booking Setup
echo  ========================================
echo.

REM Target installation directory
set "INSTALL_DIR=C:\TanovixEPR"

echo  Installing to: %INSTALL_DIR%
echo.

REM Create install directory
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

REM ---- STEP 1: Install SQL Server Express if not found ----
echo  [1/5] Checking SQL Server Express...
sc query MSSQL$SQLEXPRESS >nul 2>nul
if errorlevel 1 (
    echo        Not found. Installing SQL Server 2022 Express...
    echo.
    echo        SQL Server setup will open now.
    echo        Select "Basic" installation type and follow the prompts.
    echo        Wait for it to finish, then press any key here.
    echo.
    start /wait "" "%~dp0SQL2022-SSEI-Expr.exe"
    echo.
    echo        SQL Server installation done.
    REM Start the SQL Server service if not running
    net start MSSQL$SQLEXPRESS 2>nul
) else (
    echo        SQL Server Express found.
)
echo.

REM ---- STEP 2: Install Node.js if not found ----
echo  [2/5] Checking Node.js...
where node >nul 2>nul
if errorlevel 1 (
    echo        Not found. Installing Node.js v20.18.1...
    echo        Please wait...
    msiexec /i "%~dp0node-v20.18.1-x64.msi" /qn /norestart
    if errorlevel 1 (
        echo        Silent install failed, opening installer...
        msiexec /i "%~dp0node-v20.18.1-x64.msi"
    )
    REM Refresh PATH for this session
    set "PATH=%PATH%;C:\Program Files\nodejs"
    echo        Node.js installed.
) else (
    echo        Node.js found.
)
echo.

REM ---- STEP 3: Extract application files ----
echo  [3/5] Extracting application files...
powershell -Command "Expand-Archive -Path '%~dp0courier-booking-demo.zip' -DestinationPath '%INSTALL_DIR%' -Force"
if errorlevel 1 (
    echo  ERROR: Failed to extract files.
    pause
    exit /b 1
)
echo        Done.
echo.

REM ---- STEP 4: Install npm dependencies ----
echo  [4/5] Installing dependencies...
cd /d "%INSTALL_DIR%\server"
if not exist "node_modules" (
    call npm install --production --ignore-scripts 2>nul
    if errorlevel 1 (
        echo        Retrying...
        call npm install --production 2>nul
    )
)
echo        Done.
echo.

REM ---- STEP 5: Setup demo database ----
echo  [5/5] Setting up demo database...
cd /d "%INSTALL_DIR%"
powershell -ExecutionPolicy Bypass -File "%INSTALL_DIR%\setup-demo-db.ps1" -Server "localhost\SQLEXPRESS" -Database "courier_demo"
echo.

REM ---- Create desktop shortcut ----
echo  Creating desktop shortcut...
powershell -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut([Environment]::GetFolderPath('Desktop') + '\Tanovix EPR Demo.lnk'); $s.TargetPath = '%INSTALL_DIR%\demo-launcher.bat'; $s.WorkingDirectory = '%INSTALL_DIR%'; $s.IconLocation = 'shell32.dll,21'; $s.Description = 'Launch Tanovix EPR Demo'; $s.Save()"
echo        Shortcut created on Desktop.
echo.

echo  ========================================
echo   Installation Complete!
echo  ========================================
echo.
echo  To start: Double-click "Tanovix EPR Demo" on Desktop
echo  Login:    admin / admin123
echo.

set /p LAUNCH="  Launch now? (Y/N): "
if /i "%LAUNCH%"=="Y" (
    start "" "%INSTALL_DIR%\demo-launcher.bat"
)

echo.
pause
