
  TANOVIX EPR - Courier Booking Demo
  ===================================

  REQUIREMENTS
  ------------
  1. Windows 10/11
  2. Node.js (v18 or later)  -  https://nodejs.org
  3. SQL Server Express       -  https://www.microsoft.com/en-us/sql-server/sql-server-downloads

  QUICK START
  -----------
  1. Install Node.js and SQL Server Express if not already installed
  2. Double-click  demo-launcher.bat
     - First run: auto-creates the demo database and installs dependencies
     - Opens browser to  http://localhost:4002

  LOGIN
  -----
  Username: admin
  Password: admin123

  NOTES
  -----
  - This demo is locked to the first machine it runs on (hardware fingerprint)
  - The demo expires 7 days after first activation
  - Demo database: courier_demo (SQL Server Express, Windows Auth)
  - To reset the database: drop 'courier_demo' in SSMS and re-run the launcher

  TROUBLESHOOTING
  ---------------
  - "sqlcmd not found": Install SQL Server command line tools
  - "Node.js not found": Install from https://nodejs.org
  - Database errors: Check SQL Server Express is running (services.msc > SQL Server)
  - Port conflict: Set PORT=XXXX before running demo-launcher.bat

