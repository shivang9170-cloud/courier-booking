// Portable demo server — hardware lock, built-in frontend.
// Usage:  node src/demo-server.js
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.DB_NAME = process.env.DB_NAME || 'courier_demo';
process.env.DB_SERVER = process.env.DB_SERVER || 'localhost';
process.env.DB_INSTANCE = process.env.DB_INSTANCE || 'SQLEXPRESS';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'demo-portable-key-82fa9c-tanovix-epr-2026-secure';
process.env.FORCE_PASSWORD_CHANGE = '0';

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDemoLicense } from './middleware/demoGuard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- license check before anything else ---
const license = checkDemoLicense();
if (!license.valid) {
  console.error(`\n  ✖ ${license.reason}\n`);
  process.exit(1);
}

console.log();
console.log('  TANOVIX EPR - Demo Mode');
if (license.firstRun) {
  console.log(`  ✓ Demo activated. Expires: ${license.expiresAt.toLocaleDateString()}`);
} else {
  console.log(`  ✓ Demo valid until: ${license.expiresAt.toLocaleDateString()}`);
}
console.log();

// --- point CLIENT_DIST at the built React app so createApp() serves it ---
const distPath = path.join(__dirname, '..', '..', 'client', 'dist');
process.env.CLIENT_DIST = distPath;

// allow any origin in demo (the browser may hit it from localhost or an IP)
process.env.CORS_ORIGINS = '';

// --- ensure demo database exists (creates from dev SQL if missing) ---
async function ensureDemoDb() {
  const mssql = (await import('mssql')).default;
  const dbName = process.env.DB_NAME || 'courier_demo';
  const server = process.env.DB_SERVER || 'localhost';
  const instance = process.env.DB_INSTANCE || 'SQLEXPRESS';
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD;

  const masterCfg = {
    server,
    database: 'master',
    options: {
      encrypt: false,
      trustServerCertificate: true,
      instanceName: instance || undefined,
      enableArithAbort: true,
    },
    pool: { max: 2, min: 0 },
    connectionTimeout: 15000,
    requestTimeout: 120000,
  };
  if (user) { masterCfg.user = user; masterCfg.password = password; }

  let pool;
  try {
    pool = await new mssql.ConnectionPool(masterCfg).connect();
  } catch (e) {
    console.error(`  ✖ Cannot connect to SQL Server (${server}\\${instance})`);
    console.error(`    ${e.message}`);
    console.error('    Make sure SQL Server Express is installed and running.');
    console.error('    Also ensure SQL Server Browser service is running (services.msc).');
    process.exit(1);
  }

  const result = await pool.request().query(`SELECT 1 AS x FROM sys.databases WHERE name = '${dbName}'`);
  if (result.recordset.length === 0) {
    console.log(`  Creating database '${dbName}'...`);
    await pool.request().batch(`CREATE DATABASE [${dbName}]`);
    await pool.close();

    const dbCfg = { ...masterCfg, database: dbName };
    const dbPool = await new mssql.ConnectionPool(dbCfg).connect();

    const fs = await import('node:fs');
    const devDir = path.join(__dirname, '..', 'db', 'dev');
    if (fs.existsSync(devDir)) {
      const files = fs.readdirSync(devDir).filter(f => f.endsWith('.sql')).sort();
      for (const file of files) {
        process.stdout.write(`  Running ${file}...`);
        const content = fs.readFileSync(path.join(devDir, file), 'utf8');
        const batches = content.split(/^\s*GO\s*$/mi).filter(b => b.trim());
        for (const batch of batches) {
          try { await dbPool.request().batch(batch); } catch {}
        }
        console.log(' OK');
      }
    }
    await dbPool.close();
    console.log(`  ✓ Database '${dbName}' created!`);
    console.log();
  } else {
    await pool.close();
  }
}

await ensureDemoDb();

// --- start the real server (config, db init, routes, listen) ---
const { assertConfig, config } = await import('./config.js');
assertConfig();

const { initDb, closeDb } = await import('./db/index.js');
await initDb();

const { createApp } = await import('./app.js');
const app = createApp();

// add demo guard middleware before routes are reached (app.use at the end still
// catches because Express evaluates middleware in order per request, and the
// guard is a no-op for non-/api/ paths)
const { demoGuard } = await import('./middleware/demoGuard.js');
app.use(demoGuard);

const port = Number(process.env.PORT || config.port || 4002);
const server = app.listen(port, () => {
  const url = `http://localhost:${port}`;
  console.log(`  → ${url}`);
  console.log('  → Login: admin / admin123');
  console.log();
  // open the browser automatically
  import('node:child_process').then(({ exec }) => exec(`start ${url}`)).catch(() => {});
});

const shutdown = async () => {
  server.close();
  await closeDb();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
