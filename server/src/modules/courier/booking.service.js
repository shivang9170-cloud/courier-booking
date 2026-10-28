// Courier booking helpers (courier booking copy): the cities of the sender / receiver and the temporary clients
// (db/dev/68-courier-temp-client.sql) — every new sender / receiver of a booking, found again by name or mobile, deleted
// when no booking has used it for 30 days.
import { query } from '../../db/index.js';
import { notFound } from '../../middleware/errors.js';
import { logger } from '../../utils/logger.js';
import { s } from '../../utils/values.js';

export const TEMP_CLIENT_DAYS = 30;
const PURGE_EVERY = 6 * 60 * 60 * 1000;
const mobileOf = (v) => s(v).replace(/\D/g, '').slice(-10);

// ------------------------------------------------------------------ cities

/** Active cities by name: [{ value: city code, label, name, state }] */
export async function searchCities(q = '') {
  const rows = await query(
    `select top 20 c.city_code, c.city_name, st.state_name from city_master c left join state_master st on st.state_code = c.state_code
      where c.active_flag = 'Active' and c.city_name like @q + '%' order by c.city_name`, { q });
  return rows.map((r) => ({
    value: s(r.city_code), name: s(r.city_name), state: s(r.state_name), label: `${s(r.city_name)}${r.state_name ? `, ${s(r.state_name)}` : ''}`,
  }));
}

/** A city, its state and the branch serving it — one branch in this copy, so the login's branch when none does. */
export async function cityInfo(user, code) {
  const [c] = await query(
    `select c.city_code, c.city_name, st.state_name from city_master c left join state_master st on st.state_code = c.state_code
      where c.city_code = @c`, { c: code });
  if (!c) throw notFound('City not found');
  const [b] = await query(
    `select top 1 branch_code from (
       select branch_code, 0 as o from branch_master where city_code = @c and status = 'Active'
       union all select branch_code, 1 from New_Location_master where City_Code = @c and isnull(branch_code, '') <> '') x
      order by o, branch_code`, { c: code });
  return { code: s(c.city_code), name: s(c.city_name), state: s(c.state_name), branch: s(b?.branch_code) || user.currentBranch.code };
}

// ------------------------------------------------------------------ temporary clients

const tempOut = (r) => ({
  id: r.id, name: s(r.name), phone: s(r.mobile), address: s(r.address), city: s(r.city), cityCode: s(r.city_code), state: s(r.state),
  pinCode: s(r.pin_code), gstin: s(r.gstin), lastUsed: r.last_used_on,
});
const LIVE = `last_used_on >= dateadd(day, -${TEMP_CLIENT_DAYS}, getdate())`;

/** Temporary clients whose name or mobile has the text, most recently used first. */
export async function searchTempClients(q) {
  const rows = await query(
    `select top 15 * from courier_temp_client where (name like @t or mobile like @t) and ${LIVE} order by last_used_on desc`, { t: `%${q}%` });
  return rows.map(tempOut);
}

/** The temporary client with this mobile (null: none). */
export async function tempClientByMobile(mobile) {
  const [r] = await query(`select * from courier_temp_client where mobile = @m and ${LIVE}`, { m: mobileOf(mobile) });
  return r ? tempOut(r) : null;
}

/**
 * After a booking is saved: its sender and receiver become (or stay, used today) temporary clients — the customers of the
 * "on client", never the client itself (that is the client master). Not a saved Consignor-master party (it has a code),
 * and only with a name and a 10-digit mobile.
 */
export async function rememberParties(d, user) {
  const parties = [d.consigner, d.consignee].filter((p) => p && !s(p.code) && s(p.name) && /^\d{10}$/.test(mobileOf(p.phone)));
  for (const p of parties) {
    await query(
      `merge courier_temp_client with (holdlock) t using (select @m as mobile) x on t.mobile = x.mobile
        when matched then update set name = @n, address = @a, city = @c, state = @st, pin_code = @p, gstin = @g, last_used_on = getdate(),
               city_code = (select top 1 city_code from city_master where city_name = @c)
        when not matched then insert (mobile, name, address, city, city_code, state, pin_code, gstin, created_by)
               values (@m, @n, @a, @c, (select top 1 city_code from city_master where city_name = @c), @st, @p, @g, @u);`,
      { m: mobileOf(p.phone), n: s(p.name), a: s(p.address), c: s(p.city), st: s(p.state), p: s(p.pinCode), g: s(p.gstin), u: s(user.userId) });
  }
}

/** Deletes the temporary clients no booking has used for 30 days; returns how many. */
export async function purgeTempClients() {
  const rows = await query(`delete from courier_temp_client output deleted.id where last_used_on < dateadd(day, -${TEMP_CLIENT_DAYS}, getdate())`);
  return rows.length;
}

/** At API start and every 6 hours (server.js). */
export function startTempClientPurge() {
  const run = () => purgeTempClients()
    .then((n) => { if (n) logger.info(`Temporary clients: deleted ${n} not used for ${TEMP_CLIENT_DAYS} days`); })
    .catch((err) => logger.error('Temporary clients clean-up failed', { err: err.message }));
  run();
  setInterval(run, PURGE_EVERY).unref();
}
