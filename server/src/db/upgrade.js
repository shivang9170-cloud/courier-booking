// Brings the database up to date when the API starts (server.js), so a new version needs no manual SQL step.
//
//   1. the upgrade scripts db/dev/39..98-*.sql — each written to be safe to run again — that this database has not had
//      in their current form: tblSchemaUpgrade keeps each file's name and checksum, a changed file runs again
//   2. the menu procedures (usp_Apply…Menu), every start: they add menu items that are missing, e.g. on a database
//      started from prod/fresh-start.sql, and change nothing that is already there
//
// A database that is not set up yet (no menu) is left alone. A script that fails is logged and tried again at the next
// start; the API starts anyway. DB_AUTO_UPGRADE=0 turns all of it off. UPGRADE-DB.ps1 (backup + demo clean-up) still
// works as before. Same order and range as UPGRADE-DB.ps1: 00..38 create the base schema, 99-seed.sql is dev data only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool } from './index.js';
import { logger } from '../utils/logger.js';

const DEV_DIR = fileURLToPath(new URL('../../db/dev/', import.meta.url));
const FIRST = 39;
const LAST = 98;
// courier booking copy: only the menus of what this copy has (masters, reports, courier booking, rate master)
const MENU_PROCS = ['usp_ApplyMasterMenus', 'usp_ApplyCourierBookingMenu', 'usp_ApplyCourierRateMenu', 'usp_ApplyCourierManifestMenu', 'usp_ApplyCourierBookingEditMenu', 'usp_ApplyCourierReportMenus'];

/** The upgrade scripts in order: [{ file, batches, checksum }]. Line endings do not change the checksum. */
export function upgradeScripts(dir = DEV_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => /^\d+-.*\.sql$/i.test(f))
    .filter((f) => { const n = Number(f.split('-')[0]); return n >= FIRST && n <= LAST; })
    .sort()
    .map((file) => {
      const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
      return {
        file,
        checksum: crypto.createHash('sha256').update(text).digest('hex'),
        batches: text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean),
      };
    });
}

/** Runs what is missing; returns { applied: [file], failed: [{ file, error }], skipped?: reason }. */
export async function upgradeDatabase({ dir = DEV_DIR } = {}) {
  if (process.env.USE_SQLITE === '1') {
    logger.info('Database upgrade skipped in SQLite demo mode');
    return { applied: [], failed: [], skipped: 'sqlite' };
  }
  const pool = await getPool('main');
  const run = (text) => pool.request().batch(text);
  const result = { applied: [], failed: [] };

  const [ready] = (await run(`select case when object_id('MasterMenu') is not null
                                          and exists (select 1 from MasterMenu) then 1 else 0 end as ok`)).recordset;
  if (!ready?.ok) {
    logger.info('Database upgrade skipped: the database is not set up yet (no menu)');
    return { ...result, skipped: 'not set up' };
  }

  await run(`if object_id('tblSchemaUpgrade') is null
               create table tblSchemaUpgrade (FileName varchar(200) not null primary key, Checksum char(64) not null,
                                              AppliedOn datetime not null default getdate());`);
  const done = new Map((await run('select FileName, Checksum from tblSchemaUpgrade')).recordset
    .map((r) => [String(r.FileName).trim(), String(r.Checksum).trim()]));

  for (const s of upgradeScripts(dir)) {
    if (done.get(s.file) === s.checksum) continue;
    try {
      for (const b of s.batches) await run(b);
      const req = pool.request();
      req.input('f', s.file);
      req.input('c', s.checksum);
      await req.query(`merge tblSchemaUpgrade t using (select @f as FileName) x on t.FileName = x.FileName
                       when matched then update set Checksum = @c, AppliedOn = getdate()
                       when not matched then insert (FileName, Checksum) values (@f, @c);`);
      result.applied.push(s.file);
      logger.info(`Database upgrade: applied ${s.file}`);
    } catch (err) {
      result.failed.push({ file: s.file, error: err.message });
      logger.error(`Database upgrade: ${s.file} failed — tried again at the next start`, { err: err.message });
    }
  }

  for (const proc of MENU_PROCS) {
    try {
      await run(`if object_id('${proc}') is not null exec ${proc};`);
    } catch (err) {
      result.failed.push({ file: proc, error: err.message });
      logger.error(`Database upgrade: ${proc} failed`, { err: err.message });
    }
  }
  return result;
}
