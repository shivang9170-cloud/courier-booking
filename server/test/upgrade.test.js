// Start-up database upgrade (server/src/db/upgrade.js) against the local DEV database.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertConfig, config } from '../src/config.js';
import { closeDb, initDb, query } from '../src/db/index.js';
import { upgradeDatabase, upgradeScripts } from '../src/db/upgrade.js';

const enabled = Boolean(config.db?.database?.endsWith('_dev'));

test('the upgrade scripts are 39..98 in order; the seed and paused files are left out', () => {
  const files = upgradeScripts().map((s) => s.file);
  assert.equal(files[0], '39-account-master.sql');
  assert.ok(files.includes('50-company-master.sql'));
  assert.ok(!files.some((f) => f.startsWith('99-') || f.endsWith('.paused') || Number(f.split('-')[0]) < 39));
  assert.deepEqual(files, [...files].sort());
});

test('Windows and Unix line endings give the same checksum', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upg-'));
  try {
    fs.writeFileSync(path.join(dir, '90-a.sql'), 'select 1\r\nGO\r\nselect 2\r\n');
    const [crlf] = upgradeScripts(dir);
    fs.writeFileSync(path.join(dir, '90-a.sql'), 'select 1\nGO\nselect 2\n');
    const [lf] = upgradeScripts(dir);
    assert.equal(crlf.checksum, lf.checksum);
    assert.deepEqual(lf.batches, ['select 1', 'select 2']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

describe('upgrade on the dev database', { skip: !enabled && 'DB_NAME is not a *_dev database' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upg-'));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  const cleanup = () => query(`if object_id('tst_upgrade_probe') is not null drop table tst_upgrade_probe;
                               if object_id('tblSchemaUpgrade') is not null delete from tblSchemaUpgrade where FileName like '9_-tst-%';`);

  before(async () => { assertConfig(); await initDb(); await cleanup(); });
  after(async () => { await cleanup(); await closeDb(); fs.rmSync(dir, { recursive: true, force: true }); });

  test('the project scripts are all in: a second start applies nothing and the menu items are there', async () => {
    await upgradeDatabase();
    const again = await upgradeDatabase();
    assert.deepEqual(again.applied, []);
    assert.deepEqual(again.failed, []);
    const rows = await query("select FileName from tblSchemaUpgrade where FileName in ('39-account-master.sql', '50-company-master.sql')");
    assert.equal(rows.length, 2);
    assert.equal((await query("select count(*) as k from SubMenu where SubMenuUrl = 'Master/Company_Master.aspx'"))[0].k, 1);
    assert.ok((await query("select col_length('CompanyMster', 'LogoData') as l"))[0].l);
  });

  test('a new script runs once, again when it changes; a failing one is not marked and is tried again', async () => {
    write('97-tst-probe.sql', `if object_id('tst_upgrade_probe') is null create table tst_upgrade_probe (n int);
GO
insert into tst_upgrade_probe values (1);`);
    const first = await upgradeDatabase({ dir });
    assert.deepEqual(first.applied, ['97-tst-probe.sql']);
    assert.deepEqual((await upgradeDatabase({ dir })).applied, []);
    assert.equal((await query('select count(*) as k from tst_upgrade_probe'))[0].k, 1);

    write('97-tst-probe.sql', `if object_id('tst_upgrade_probe') is null create table tst_upgrade_probe (n int);
GO
insert into tst_upgrade_probe values (2);`);
    assert.deepEqual((await upgradeDatabase({ dir })).applied, ['97-tst-probe.sql']);
    assert.equal((await query('select count(*) as k from tst_upgrade_probe'))[0].k, 2);

    write('98-tst-broken.sql', 'select * from tst_no_such_table;');
    const broken = await upgradeDatabase({ dir });
    assert.equal(broken.failed[0]?.file, '98-tst-broken.sql');
    assert.equal((await query("select count(*) as k from tblSchemaUpgrade where FileName = '98-tst-broken.sql'"))[0].k, 0);
    assert.equal((await upgradeDatabase({ dir })).failed[0]?.file, '98-tst-broken.sql');
  });
});
