// Courier rate master — db/dev/67-courier-rates.sql. A rate card is General (walk-in), a client's, or the franchises' (all
// or one), uploaded from Excel as slab columns (the screen reads the file and sends its rows); its basis says what From /
// To hold: the client's PIN zone (courier_pin_zone), the state, city, location or the PIN itself. From blank = anywhere.
//
// A booking's freight (quote): the client's card, else General; the lane is the one whose To is the destination's value
// on the card's basis (and From the origin's, or blank), the most exact service / content first. The chargeable weight
// falls in the first slab whose "upto" holds it; above the last slab every further "ADD x kg" (or part) adds its rate;
// MIN is the least freight. COD / FOV / ODA come from the card. A franchise booking also gets the franchise's cost
// (the franchise card, else the franchises' general card).
import { exec, query, withTransaction } from '../../db/index.js';
import { HttpError, notFound } from '../../middleware/errors.js';
import { s, n, round2 } from '../../utils/values.js';
import { pinInfo } from '../docket/docket.service.js';

// SQL datetimes are local wall-clock; the driver hands them over as UTC — sent as 'YYYY-MM-DDTHH:mm:ss' with no zone
const local = (v) => (v ? new Date(v).toISOString().slice(0, 19) : null);

export const RATE_FOR = ['GENERAL', 'CLIENT', 'FRANCHISE'];
export const BASIS = ['ZONE', 'STATE', 'CITY', 'LOCATION', 'PIN'];
const CONTENT = { DOX: 'DOX', DOC: 'DOX', DOCUMENT: 'DOX', NONDOX: 'NONDOX', NONDOC: 'NONDOX', PARCEL: 'NONDOX', ALL: 'ALL', '': 'ALL' };
const up = (v) => s(v).toUpperCase().replace(/\s+/g, ' ');
const MAX_LINES = 20000;

async function bookingModes() {
  const { recordset } = await exec('Get_BookingMode');
  return recordset.map((r) => ({ code: up(r.mode_code), name: up(r.mode_name) }));
}

/** what the screen needs: modes, zones in use, clients, franchises, the active cards */
export async function options(user) {
  const [modes, zones, clients, franchises, cards] = await Promise.all([
    bookingModes(),
    query('select zone, count(*) as pins from courier_pin_zone group by zone order by zone'),
    query(`select client_code, client_name from client_Master where isnull(is_Active, 1) = 1
             and (@div = '' or ',' + isnull(DivCode, '') + ',' like '%,' + @div + ',%') order by client_name`, { div: s(user.divCode) }),
    query(`select FranCode, FranName from Franchise_Master union select FranCode, FranName from MasterFranchise order by FranName`),
    listCards(),
  ]);
  return {
    modes: modes.map((m) => ({ value: m.code, label: m.name })),
    zones: zones.map((z) => ({ zone: s(z.zone), pins: n(z.pins) })),
    clients: clients.map((c) => ({ value: s(c.client_code), label: `${s(c.client_name)} (${s(c.client_code)})`, name: s(c.client_name) })),
    franchises: franchises.map((f) => ({ value: s(f.FranCode), label: `${s(f.FranName)} (${s(f.FranCode)})`, name: s(f.FranName) })),
    cards,
  };
}

export async function listCards() {
  const rows = await query('select * from courier_rate_card where active = 1 order by rate_for, party_name, party_code');
  return rows.map(cardOut);
}
const cardOut = (c) => ({
  id: c.id, rateFor: s(c.rate_for), partyCode: s(c.party_code), partyName: s(c.party_name), basis: s(c.basis),
  codPct: n(c.cod_pct), codMin: n(c.cod_min), fovPct: n(c.fov_pct), fovMin: n(c.fov_min), odaAwb: n(c.oda_awb), odaKg: n(c.oda_kg),
  fileName: s(c.file_name), lines: n(c.lines), uploadedBy: s(c.uploaded_by), uploadedAt: local(c.uploaded_at),
});

/** one card with its lanes (to show / download) */
export async function getCard(id) {
  const [c] = await query('select * from courier_rate_card where id = @id', { id });
  if (!c) throw notFound('Rate card not found');
  const lines = await query('select * from courier_rate_line where card_id = @id order by service, content, from_value, to_value', { id });
  return { ...cardOut(c), active: Boolean(c.active), lanes: lines.map(lineOut) };
}
const lineOut = (l) => ({
  service: s(l.service), content: s(l.content), from: s(l.from_value), to: s(l.to_value), slabs: JSON.parse(l.slabs || '[]'),
  addPer: l.add_per === null ? null : n(l.add_per), addRate: l.add_rate === null ? null : n(l.add_rate),
  minCharge: l.min_charge === null ? null : n(l.min_charge),
});

/** the values a basis allows, upper case (for checking an upload) */
async function allowed(basis) {
  if (basis === 'ZONE') return new Set((await query('select distinct zone as v from courier_pin_zone')).map((r) => up(r.v)));
  if (basis === 'STATE') return new Set((await query('select state_name as v from state_master')).map((r) => up(r.v)));
  if (basis === 'CITY') return new Set((await query('select city_name as v from city_master union select city_code from city_master')).map((r) => up(r.v)));
  if (basis === 'LOCATION') {
    return new Set((await query('select Location_Name as v from New_Location_master union select Location_Code from New_Location_master')).map((r) => up(r.v)));
  }
  return null;   // PIN: any 6 digits
}

/**
 * Check and save an uploaded card (it replaces the party's active one). body: { rateFor, partyCode, partyName, basis,
 * codPct, codMin, fovPct, fovMin, odaAwb, odaKg, fileName, lanes: [{ row, service, content, from, to, slabs, addPer, addRate, minCharge }] }
 * Every problem is reported with its Excel row; nothing is saved while there is one.
 */
export async function saveCard(user, b) {
  const rateFor = up(b.rateFor);
  const basis = up(b.basis);
  const partyCode = rateFor === 'GENERAL' ? '' : s(b.partyCode);
  if (rateFor === 'CLIENT' && !partyCode) throw new HttpError(422, 'Choose the client');
  const lanes = b.lanes ?? [];
  if (!lanes.length) throw new HttpError(422, 'The file has no rate lines');
  if (lanes.length > MAX_LINES) throw new HttpError(422, `At most ${MAX_LINES} lines in one card`);

  const modes = await bookingModes();
  const modeOf = (v) => { const x = up(v); if (!x || x === 'ALL') return 'ALL'; return modes.find((m) => m.code === x || m.name === x)?.code ?? null; };
  const values = await allowed(basis);
  const okValue = (v) => (basis === 'PIN' ? /^\d{6}$/.test(v) : values.has(v));
  const problems = [];
  const seen = new Map();
  const clean = [];
  for (const l of lanes) {
    const at = `Row ${l.row ?? '?'}`;
    const service = modeOf(l.service);
    const content = CONTENT[up(l.content)];
    const from = up(l.from);
    const to = up(l.to);
    if (!service) problems.push(`${at}: service "${s(l.service)}" is not a booking mode (${modes.map((m) => m.name).join(', ')} or ALL)`);
    if (!content) problems.push(`${at}: content "${s(l.content)}" — use DOX, NONDOX or ALL`);
    if (!to) problems.push(`${at}: To is empty`);
    else if (!okValue(to)) problems.push(`${at}: To "${to}" is not a ${basis.toLowerCase()}${basis === 'ZONE' ? ' of the PIN zone list (upload the zones first)' : ''}`);
    if (from && !okValue(from)) problems.push(`${at}: From "${from}" is not a ${basis.toLowerCase()}`);
    const slabs = (l.slabs ?? []).filter((x) => x && n(x.upto) > 0 && x.rate !== null && x.rate !== '' && Number.isFinite(Number(x.rate)))
      .map((x) => ({ upto: n(x.upto), rate: round2(n(x.rate)) })).sort((a, z) => a.upto - z.upto);
    if (!slabs.length) problems.push(`${at}: no slab rate`);
    if (slabs.some((x) => x.rate < 0)) problems.push(`${at}: a slab rate is below 0`);
    const addPer = l.addPer === null || l.addPer === undefined || l.addPer === '' ? null : n(l.addPer);
    const addRate = l.addRate === null || l.addRate === undefined || l.addRate === '' ? null : round2(n(l.addRate));
    if ((addRate !== null) && !(addPer > 0)) problems.push(`${at}: the ADD column needs its weight in the heading (e.g. "ADD 0.5")`);
    const key = `${service}|${content}|${from}|${to}`;
    if (seen.has(key)) problems.push(`${at}: the same lane as row ${seen.get(key)}`);
    else seen.set(key, l.row ?? '?');
    clean.push({ service, content, from, to, slabs, addPer: addRate === null ? null : addPer, addRate, minCharge: l.minCharge === null || l.minCharge === undefined || l.minCharge === '' ? null : round2(n(l.minCharge)) });
    if (problems.length > 200) break;
  }
  if (problems.length) throw new HttpError(422, `${problems.length} problem(s) in the file — nothing saved`, problems.slice(0, 200).map((message) => ({ path: 'lanes', message })));

  const id = await withTransaction(async (tx) => {
    await query('update courier_rate_card set active = 0 where rate_for = @rf and party_code = @pc and active = 1', { rf: rateFor, pc: partyCode }, { tx });
    const [c] = await query(
      `insert into courier_rate_card(rate_for, party_code, party_name, basis, cod_pct, cod_min, fov_pct, fov_min, oda_awb, oda_kg, file_name, lines, uploaded_by)
       output inserted.id values (@rf, @pc, @pn, @basis, @codPct, @codMin, @fovPct, @fovMin, @odaAwb, @odaKg, @file, @lines, @u)`,
      { rf: rateFor, pc: partyCode, pn: s(b.partyName) || null, basis, codPct: n(b.codPct), codMin: n(b.codMin), fovPct: n(b.fovPct), fovMin: n(b.fovMin),
        odaAwb: n(b.odaAwb), odaKg: n(b.odaKg), file: s(b.fileName).slice(0, 200) || null, lines: clean.length, u: user.userId }, { tx });
    // all lanes in one statement (OPENJSON), 2000 at a time
    for (let i = 0; i < clean.length; i += 2000) {
      await query(
        `insert into courier_rate_line(card_id, service, content, from_value, to_value, slabs, add_per, add_rate, min_charge)
         select @id, service, content, isnull(from_value, ''), to_value, slabs, add_per, add_rate, min_charge
           from openjson(@j) with (service varchar(20), content varchar(10), from_value varchar(60), to_value varchar(60),
                                   slabs nvarchar(max) '$.slabs' as json, add_per decimal(9, 3), add_rate decimal(18, 2), min_charge decimal(18, 2))`,
        { id: c.id, j: JSON.stringify(clean.slice(i, i + 2000).map((x) => ({
          service: x.service, content: x.content, from_value: x.from, to_value: x.to, slabs: x.slabs, add_per: x.addPer, add_rate: x.addRate, min_charge: x.minCharge,
        }))) }, { tx });
    }
    return c.id;
  });
  return { id, lines: clean.length, message: `Rate card saved: ${rateFor}${partyCode ? ` ${partyCode}` : ''} · ${basis} · ${clean.length} lane(s)` };
}

/** take a card off (the party then falls back to General / the franchises' card) */
export async function removeCard(id) {
  await query('update courier_rate_card set active = 0 where id = @id', { id });
  return { id, message: 'Rate card switched off' };
}

// ------------------------------------------------------------------ PIN zones

export async function zoneList() {
  const rows = await query('select pin_code, zone from courier_pin_zone order by zone, pin_code');
  return rows.map((r) => ({ pin: s(r.pin_code), zone: s(r.zone) }));
}

/** PIN → zone rows from Excel; replace = the old list goes first, else added / changed. */
export async function saveZones(user, { rows = [], replace = false }) {
  const problems = [];
  const seen = new Map();
  const clean = [];
  for (const r of rows) {
    const pin = s(r.pin).replace(/\.0+$/, '');
    const zone = up(r.zone);
    if (!/^\d{6}$/.test(pin)) problems.push(`Row ${r.row}: PIN "${s(r.pin)}" is not 6 digits`);
    if (!zone) problems.push(`Row ${r.row}: zone is empty`);
    else if (zone.length > 20) problems.push(`Row ${r.row}: zone "${zone}" is longer than 20 letters`);
    if (seen.has(pin)) problems.push(`Row ${r.row}: PIN ${pin} again (row ${seen.get(pin)})`);
    else seen.set(pin, r.row);
    clean.push({ pin, zone });
    if (problems.length > 200) break;
  }
  if (!clean.length) throw new HttpError(422, 'The file has no PIN rows');
  if (problems.length) throw new HttpError(422, `${problems.length} problem(s) in the file — nothing saved`, problems.slice(0, 200).map((message) => ({ path: 'rows', message })));
  await withTransaction(async (tx) => {
    if (replace) await query('delete from courier_pin_zone', {}, { tx });
    for (let i = 0; i < clean.length; i += 5000) {
      await query(
        `merge courier_pin_zone t
         using (select pin, zone from openjson(@j) with (pin varchar(6), zone varchar(20))) x on t.pin_code = x.pin
         when matched then update set zone = x.zone, updated_at = getdate()
         when not matched then insert (pin_code, zone) values (x.pin, x.zone);`,
        { j: JSON.stringify(clean.slice(i, i + 5000)) }, { tx });
    }
  });
  const [c] = await query('select count(*) as c, count(distinct zone) as z from courier_pin_zone');
  return { saved: clean.length, total: n(c.c), zones: n(c.z), message: `${clean.length} PIN(s) saved · ${n(c.c)} PINs in ${n(c.z)} zone(s) now` };
}

// ------------------------------------------------------------------ freight

/** a place's values on each basis (upper case): the destination from its PIN, the origin from the booking location */
function valuesOf(p) {
  return {
    ZONE: [up(p.zone)], STATE: [up(p.state)], CITY: [up(p.city), up(p.cityCode)], LOCATION: [up(p.area), up(p.locationCode)], PIN: [up(p.pin)],
  };
}
async function originOf(user, locationCode) {
  let loc = s(locationCode);
  if (!loc) loc = s((await query('select location from branch_master where branch_code = @b', { b: user.currentBranch.code }))[0]?.location);
  if (!loc) return null;
  const [l] = await query('select top 1 Pin_Code from New_Location_master where Location_Code = @l', { l: loc });
  return s(l?.Pin_Code) ? pinInfo(s(l.Pin_Code)) : null;
}

/** freight for a weight on a lane's slabs */
export function slabFreight(lane, weight) {
  const w = Math.max(n(weight), 0.001);
  const hit = lane.slabs.find((x) => w <= x.upto + 1e-9);
  let freight;
  let how;
  if (hit) { freight = hit.rate; how = `upto ${hit.upto} kg ₹${hit.rate}`; } else {
    const last = lane.slabs[lane.slabs.length - 1];
    if (!(lane.addPer > 0) || lane.addRate === null) return { freight: null, how: `${w} kg is above the card's last slab (${last.upto} kg) and it has no ADD rate` };
    const steps = Math.ceil(round2((w - last.upto) / lane.addPer) - 1e-9);
    freight = last.rate + steps * lane.addRate;
    how = `upto ${last.upto} kg ₹${last.rate} + ${steps} × ${lane.addPer} kg @ ₹${lane.addRate}`;
  }
  if (lane.minCharge && freight < lane.minCharge) { freight = lane.minCharge; how += ` → minimum ₹${lane.minCharge}`; }
  return { freight: round2(freight), how };
}

async function cardFor(rateFor, partyCode) {
  const [c] = await query('select * from courier_rate_card where rate_for = @rf and party_code = @pc and active = 1', { rf: rateFor, pc: partyCode });
  return c ?? null;
}

/** the best lane of a card for a booking (null: none) */
async function laneFor(card, { service, content, dest, origin }) {
  const basis = s(card.basis);
  const to = valuesOf(dest)[basis].filter(Boolean);
  if (!to.length) return null;
  const from = origin ? valuesOf(origin)[basis].filter(Boolean) : [];
  const p = { id: card.id, svc: service, cnt: content };
  const toList = to.map((v, i) => { p[`t${i}`] = v; return `@t${i}`; }).join(',');
  const fromList = from.length ? from.map((v, i) => { p[`f${i}`] = v; return `@f${i}`; }).join(',') : "''";
  const rows = await query(
    `select top 1 * from courier_rate_line
      where card_id = @id and to_value in (${toList}) and service in (@svc, 'ALL') and content in (@cnt, 'ALL')
        and (from_value = '' or from_value in (${fromList}))
      order by case when from_value = '' then 0 else 4 end + case when service = 'ALL' then 0 else 2 end + case when content = 'ALL' then 0 else 1 end desc`, p);
  return rows[0] ? lineOut(rows[0]) : null;
}

/** A destination without a (known) PIN: its city (code or name), with the rate zone most of the city's PINs have. */
async function cityPlace(city) {
  const zoneTable = (await query("select object_id('courier_pin_zone', 'U') as t"))[0]?.t;
  const [c] = await query(
    `select top 1 c.city_code, c.city_name, st.state_name,
            ${zoneTable ? `(select top 1 pz.zone from New_Location_master l join courier_pin_zone pz on pz.pin_code = l.Pin_Code
                             where l.City_Code = c.city_code group by pz.zone order by count(*) desc)` : "cast('' as varchar(20))"} as rate_zone
       from city_master c left join state_master st on st.state_code = c.state_code
      where c.city_code = @c or c.city_name = @c`, { c: city });
  if (!c) return null;
  return { serviceable: true, pin: '', locationCode: '', area: '', city: s(c.city_name), cityCode: s(c.city_code), state: s(c.state_name), zone: s(c.rate_zone), oda: false };
}

/**
 * A booking's courier freight. q: { clientCode, service (booking mode code), content (DOC / NONDOC), pin, city, originLocation,
 * weight (chargeable), codAmount, invoiceValue }: the destination by its PIN, else by its city (code or name).
 * found: false when no card has a lane for it.
 */
export async function quote(user, q) {
  let dest = s(q.pin) ? await pinInfo(s(q.pin)) : { serviceable: false };
  if (!dest.serviceable && s(q.city)) dest = (await cityPlace(s(q.city))) ?? dest;
  if (!dest.serviceable) return { found: false, note: s(q.pin) ? `PIN ${s(q.pin)} is not serviceable` : 'Choose the receiver city' };
  const origin = await originOf(user, q.originLocation);
  const content = CONTENT[up(q.content)] ?? 'NONDOX';
  const service = up(q.service);
  const weight = n(q.weight);
  const want = { service, content, dest, origin };

  let card = null;
  let lane = null;
  const client = s(q.clientCode).split(':').pop();
  if (client) { card = await cardFor('CLIENT', client); lane = card ? await laneFor(card, want) : null; }
  if (!lane) { card = await cardFor('GENERAL', ''); lane = card ? await laneFor(card, want) : null; }
  if (!lane) return { found: false, note: 'No courier rate for this lane — type the freight (or add it to the Rate Master)' };

  const f = slabFreight(lane, weight);
  if (f.freight === null) return { found: false, note: f.how };
  const cod = n(q.codAmount) > 0 && (n(card.cod_pct) > 0 || n(card.cod_min) > 0) ? round2(Math.max((n(q.codAmount) * n(card.cod_pct)) / 100, n(card.cod_min))) : 0;
  const fov = n(q.invoiceValue) > 0 && (n(card.fov_pct) > 0 || n(card.fov_min) > 0) ? round2(Math.max((n(q.invoiceValue) * n(card.fov_pct)) / 100, n(card.fov_min))) : 0;
  const odaSet = n(card.oda_awb) > 0 || n(card.oda_kg) > 0;
  const oda = dest.oda && odaSet ? round2(Math.max(n(card.oda_awb), n(card.oda_kg) * weight)) : null;
  const who = s(card.rate_for) === 'CLIENT' ? `client ${s(card.party_name) || s(card.party_code)}` : 'General';

  // a franchise booking: what the franchise pays the company
  let franchiseCost = null;
  if (user.role === 'franchisee') {
    let fc = await cardFor('FRANCHISE', s(user.userId));
    let fl = fc ? await laneFor(fc, want) : null;
    if (!fl) { fc = await cardFor('FRANCHISE', ''); fl = fc ? await laneFor(fc, want) : null; }
    if (fl) franchiseCost = slabFreight(fl, weight).freight;
  }
  return {
    found: true, cardId: card.id, rateFor: s(card.rate_for), basis: s(card.basis), lane: { service: lane.service, content: lane.content, from: lane.from, to: lane.to },
    weight, freight: f.freight, cod, fov, oda, franchiseCost,
    note: `${who} rate · ${s(card.basis)} ${lane.to}${lane.from ? ` from ${lane.from}` : ''} · ${f.how}`
      + (cod ? ` · COD ₹${cod}` : '') + (fov ? ` · FOV ₹${fov}` : '') + (oda ? ` · ODA ₹${oda}` : '')
      + (franchiseCost !== null ? ` · your cost ₹${franchiseCost}` : ''),
  };
}
