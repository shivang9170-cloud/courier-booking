import { assertConfig, config } from './config.js';
import { initDb, closeDb } from './db/index.js';
import { upgradeDatabase } from './db/upgrade.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';
import { startTempClientPurge } from './modules/courier/booking.service.js';

async function main() {
  assertConfig();
  await initDb();
  // new tables / columns / menu items of this version (never stops the API from starting)
  if (config.dbAutoUpgrade) await upgradeDatabase().catch((err) => logger.error('Database upgrade failed', { err: err.message }));
  // temporary clients not used for 30 days are deleted (now and every few hours)
  startTempClientPurge();
  const app = createApp();
  const server = app.listen(config.port, () => logger.info(`Ramas API listening on http://localhost:${config.port}`));

  const shutdown = async () => {
    logger.info('Shutting down');
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error('Failed to start', { err: err.message });
  process.exit(1);
});
