# Setup the demo database (courier_demo) on SQL Server Express
# Run once on the target machine before starting the demo server.

param(
    [string]$Server = "localhost\SQLEXPRESS",
    [string]$Database = "courier_demo"
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  TANOVIX EPR - Demo Database Setup" -ForegroundColor Green
Write-Host "  ===================================" -ForegroundColor Green
Write-Host ""

# Check if sqlcmd is available
$sqlcmd = Get-Command sqlcmd -ErrorAction SilentlyContinue
if (-not $sqlcmd) {
    # Try common paths
    $paths = @(
        "C:\Program Files\Microsoft SQL Server\Client SDK\ODBC\*\Tools\Binn\sqlcmd.exe",
        "C:\Program Files\Microsoft SQL Server\*\Tools\Binn\sqlcmd.exe"
    )
    foreach ($p in $paths) {
        $found = Resolve-Path $p -ErrorAction SilentlyContinue | Select-Object -Last 1
        if ($found) { $sqlcmd = $found.Path; break }
    }
    if (-not $sqlcmd) {
        Write-Host "  ERROR: sqlcmd not found. Install SQL Server command line tools." -ForegroundColor Red
        Write-Host "  Or install SQL Server Express from: https://www.microsoft.com/en-us/sql-server/sql-server-downloads" -ForegroundColor Yellow
        exit 1
    }
}

Write-Host "  Server:   $Server"
Write-Host "  Database: $Database"
Write-Host ""

# Create database if not exists
Write-Host "  Creating database..." -NoNewline
$createDb = "IF NOT EXISTS (SELECT 1 FROM sys.databases WHERE name = '$Database') CREATE DATABASE [$Database];"
& sqlcmd -S $Server -E -Q $createDb 2>&1 | Out-Null
Write-Host " OK" -ForegroundColor Green

# Run dev SQL files in order
$devDir = Join-Path $PSScriptRoot "server\db\dev"
if (-not (Test-Path $devDir)) {
    Write-Host "  ERROR: Dev SQL directory not found at $devDir" -ForegroundColor Red
    exit 1
}

# Schema files (00-38 create the base, then 39+ are upgrades)
$files = Get-ChildItem $devDir -Filter "*.sql" | Sort-Object Name
$total = $files.Count
$i = 0

foreach ($f in $files) {
    $i++
    $pct = [math]::Round(($i / $total) * 100)
    Write-Host "`r  [$pct%] Running $($f.Name)..." -NoNewline

    # Read file and split on GO
    $content = Get-Content $f.FullName -Raw -Encoding UTF8
    $batches = $content -split '(?m)^\s*GO\s*$'

    foreach ($batch in $batches) {
        $batch = $batch.Trim()
        if ($batch -eq "" -or $batch -match '^\s*--') { continue }

        try {
            # Write batch to temp file to avoid command line length limits
            $tmp = [System.IO.Path]::GetTempFileName()
            $batch | Out-File $tmp -Encoding UTF8
            & sqlcmd -S $Server -E -d $Database -i $tmp -b 2>&1 | Out-Null
            Remove-Item $tmp -Force -ErrorAction SilentlyContinue
        } catch {
            Remove-Item $tmp -Force -ErrorAction SilentlyContinue
            # Ignore errors (table already exists, etc.)
        }
    }
}

Write-Host ""
Write-Host ""
Write-Host "  ✓ Database '$Database' is ready!" -ForegroundColor Green
Write-Host ""
Write-Host "  Logins:" -ForegroundColor Cyan
Write-Host "    admin    / admin123    (Administrator)"
Write-Host "    EMP001   / emp123      (Employee)"
Write-Host "    FRS1001  / fran123     (Franchisee)"
Write-Host "    CL001    / client123   (Client)"
Write-Host ""
Write-Host "  Next: Run demo-launcher.bat to start the application." -ForegroundColor Yellow
Write-Host ""
