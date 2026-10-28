// Courier manifest (courier booking copy, db/dev/70-courier-manifest.sql): the bookings handed to a forwarder.
// A manifest is no. (1, 2, 3 …), date, forwarder, destination city (dest_city, db/dev/74) and the forwarder's mode, with
// its AWBs — each AWB
// a booking, not cancelled, on no other manifest. Its booked pieces, weight and amount come from the booking;
// the pieces / weight dispatched are typed (the booked ones when left blank). A CREDIT booking's amount is not sent.
import { query, withTransaction } from '../../db/index.js';
import { badRequest, conflict, notFound } from '../../middleware/errors.js';
import { s, n, iso } from '../../utils/values.js';

const CANCELLED = `(isnull(try_cast(g.IsCancel as int), 0) = 1
  or lower(ltrim(rtrim(isnull(g.grn_cancel_status, '')))) in ('yes', 'true', '1', 'cancel', 'cancelled'))`;

/** a courier booking with its booked pieces / weight / amount (the booking branch's charge row) and its manifest */
const BOOKING = `
  select g.docket_no, g.booking_date, g.destination, g.consignee_name, g.DivCode, case when ${CANCELLED} then 1 else 0 end as cancelled,
         c.sale_type, ch.pcs, ch.charge_weight, ch.charges, mi.manifest_no
    from grn_master g
    join courier_booking c on c.docket_no = g.docket_no
    outer apply (select top 1 x.pcs, x.charge_weight, x.charges from grn_docket_charge x where x.Docket_No = g.docket_no
                  order by case when isnull(x.branch, g.origin_branch) = g.origin_branch then 0 else 1 end) ch
    left join courier_manifest_item mi on mi.docket_no = g.docket_no`;

const bookingOut = (r) => {
  const credit = s(r.sale_type).toUpperCase() === 'CREDIT';
  return {
    docketNo: s(r.docket_no), bookingDate: iso(r.booking_date), destination: s(r.destination), consignee: s(r.consignee_name),
    pcs: n(r.pcs), weight: n(r.charge_weight), saleType: credit ? 'CREDIT' : 'CASH',
    amount: credit ? null : n(r.charges),   // a credit booking's rate is not shown on the screens
  };
};

/** why this booking cannot go on the manifest (null: it can) */
function refusal(r, manifestNo, user) {
  const no = s(r.docket_no);
  if (user.divCode && s(r.DivCode) && s(r.DivCode) !== user.divCode) return `AWB ${no} is not booked`;
  if (r.cancelled) return `AWB ${no} is cancelled`;
  if (r.manifest_no && Number(r.manifest_no) !== Number(manifestNo)) return `AWB ${no} is already on manifest ${r.manifest_no}`;
  return null;
}

// ------------------------------------------------------------------ screen data

export async function options(user) {
  const [[next], forwarders, modes, [pending]] = await Promise.all([
    query('select isnull(max(manifest_no), 0) + 1 as no from courier_manifest'),
    query("select code, name from courier_forwarder where status = 'Active' order by name"),
    query('select mode_code, mode_name from booking_mode order by mode_name'),
    query(`select count(*) as n from (${BOOKING}) b where b.cancelled = 0 and b.manifest_no is null
             and (@div = '' or isnull(b.DivCode, '') in ('', @div))`, { div: s(user.divCode) }),
  ]);
  return {
    nextNo: next.no,
    forwarders: forwarders.map((r) => ({ value: s(r.code), label: s(r.name) })),
    modes: modes.map((r) => ({ value: s(r.mode_code), label: s(r.mode_name) })),
    pending: n(pending?.n),
  };
}

/** bookings on no manifest yet, oldest first */
export async function pendingBookings(user) {
  const rows = await query(
    `select top 500 * from (${BOOKING}) b where b.cancelled = 0 and b.manifest_no is null
       and (@div = '' or isnull(b.DivCode, '') in ('', @div)) order by b.booking_date, b.docket_no`, { div: s(user.divCode) });
  return rows.map(bookingOut);
}

/** an AWB scanned on the manifest (manifestNo: the one being changed, whose own AWBs may stay) */
export async function awbForManifest(user, docketNo, manifestNo = 0) {
  const [r] = await query(`${BOOKING} where g.docket_no = @d`, { d: s(docketNo).toUpperCase() });
  if (!r) throw notFound(`AWB ${s(docketNo).toUpperCase()} is not booked`);
  const why = refusal(r, manifestNo, user);
  if (why) throw conflict(why);
  return bookingOut(r);
}

export async function getManifest(user, manifestNo) {
  const [h] = await query(
    `select m.*, f.name as forwarder_name, c.city_name as dest_name from courier_manifest m
       left join courier_forwarder f on f.code = m.forwarder_code left join city_master c on c.city_code = m.dest_city
      where m.manifest_no = @m`, { m: manifestNo });
  if (!h) throw notFound(`Manifest ${manifestNo} not found`);
  const items = await query(
    `select i.sn, i.disp_pcs, i.disp_weight, b.* from courier_manifest_item i join (${BOOKING}) b on b.docket_no = i.docket_no
      where i.manifest_no = @m order by i.sn`, { m: manifestNo });
  return {
    manifestNo: h.manifest_no, manifestDate: iso(h.manifest_date), forwarder: s(h.forwarder_code), forwarderName: s(h.forwarder_name),
    destination: s(h.dest_city), destinationName: s(h.dest_name) || s(h.dest_city), mode: s(h.mode_code),
    items: items.map((r) => ({ ...bookingOut(r), dispPcs: n(r.disp_pcs), dispWeight: n(r.disp_weight) })),
  };
}

// ------------------------------------------------------------------ save

/** the AWBs of a manifest being saved: each a booking, not cancelled, on no other manifest, listed once */
async function checkItems(user, items, manifestNo, tx) {
  const seen = new Set();
  const rows = [];
  for (const it of items) {
    const no = s(it.docketNo).toUpperCase();
    if (seen.has(no)) throw badRequest(`AWB ${no} is listed twice`);
    seen.add(no);
    const [r] = await query(`${BOOKING} where g.docket_no = @d`, { d: no }, { tx });
    if (!r) throw notFound(`AWB ${no} is not booked`);
    const why = refusal(r, manifestNo, user);
    if (why) throw conflict(why);
    rows.push({
      docketNo: no, pcs: n(r.pcs), weight: n(r.charge_weight), saleType: s(r.sale_type).toUpperCase() === 'CREDIT' ? 'CREDIT' : 'CASH',
      dispPcs: it.dispPcs ?? n(r.pcs), dispWeight: it.dispWeight ?? n(r.charge_weight),
    });
  }
  return rows;
}

async function writeItems(tx, manifestNo, rows) {
  await query('delete from courier_manifest_item where manifest_no = @m', { m: manifestNo }, { tx });
  for (const [i, r] of rows.entries()) {
    await query(
      `insert into courier_manifest_item(manifest_no, sn, docket_no, pcs, disp_pcs, weight, disp_weight, sale_type)
       values (@m, @sn, @d, @p, @dp, @w, @dw, @st)`,
      { m: manifestNo, sn: i + 1, d: r.docketNo, p: r.pcs, dp: r.dispPcs, w: r.weight, dw: r.dispWeight, st: r.saleType }, { tx });
  }
}

const header = (b) => ({ dt: b.manifestDate, f: b.forwarder, dc: b.destination || null, mo: b.mode || null });

export async function createManifest(user, b) {
  return withTransaction(async (tx) => {
    const [next] = await query('select isnull(max(manifest_no), 0) + 1 as no from courier_manifest with (updlock, holdlock)', {}, { tx });
    const manifestNo = next.no;
    const rows = await checkItems(user, b.items, manifestNo, tx);
    await query(
      `insert into courier_manifest(manifest_no, manifest_date, forwarder_code, dest_city, mode_code, div_code, created_by)
       values (@m, @dt, @f, @dc, @mo, @div, @u)`,
      { m: manifestNo, ...header(b), div: s(user.divCode), u: s(user.userId) }, { tx });
    await writeItems(tx, manifestNo, rows);
    return { manifestNo, message: `Manifest ${manifestNo} saved · ${rows.length} AWB` };
  });
}

/** one AWB onto a saved manifest, at once (it leaves the pending list) */
export async function addItem(user, manifestNo, it) {
  return withTransaction(async (tx) => {
    const [h] = await query('select manifest_no from courier_manifest with (updlock) where manifest_no = @m', { m: manifestNo }, { tx });
    if (!h) throw notFound(`Manifest ${manifestNo} not found`);
    const no = s(it.docketNo).toUpperCase();
    const [r] = await query(`${BOOKING} where g.docket_no = @d`, { d: no }, { tx });
    if (!r) throw notFound(`AWB ${no} is not booked`);
    const why = refusal(r, 0, user);   // on any manifest, this one too: refused
    if (why) throw conflict(why);
    const item = { ...bookingOut(r), dispPcs: it.dispPcs ?? n(r.pcs), dispWeight: it.dispWeight ?? n(r.charge_weight) };
    await query(
      `insert into courier_manifest_item(manifest_no, sn, docket_no, pcs, disp_pcs, weight, disp_weight, sale_type)
       select @m, isnull(max(sn), 0) + 1, @d, @p, @dp, @w, @dw, @st from courier_manifest_item where manifest_no = @m`,
      { m: manifestNo, d: no, p: item.pcs, dp: item.dispPcs, w: item.weight, dw: item.dispWeight, st: item.saleType }, { tx });
    await query('update courier_manifest set updated_by = @u, updated_on = getdate() where manifest_no = @m', { m: manifestNo, u: s(user.userId) }, { tx });
    return item;
  });
}

/** one AWB off a saved manifest, at once (it is pending again) */
export async function removeItem(user, manifestNo, docketNo) {
  const no = s(docketNo).toUpperCase();
  return withTransaction(async (tx) => {
    const gone = await query('delete from courier_manifest_item output deleted.id where manifest_no = @m and docket_no = @d', { m: manifestNo, d: no }, { tx });
    if (!gone.length) throw notFound(`AWB ${no} is not on manifest ${manifestNo}`);
    await query('update courier_manifest set updated_by = @u, updated_on = getdate() where manifest_no = @m', { m: manifestNo, u: s(user.userId) }, { tx });
    return { message: `AWB ${no} removed from manifest ${manifestNo}` };
  });
}

export async function updateManifest(user, manifestNo, b) {
  return withTransaction(async (tx) => {
    const [h] = await query('select manifest_no from courier_manifest with (updlock) where manifest_no = @m', { m: manifestNo }, { tx });
    if (!h) throw notFound(`Manifest ${manifestNo} not found`);
    const rows = await checkItems(user, b.items, manifestNo, tx);
    await query(
      `update courier_manifest set manifest_date = @dt, forwarder_code = @f, dest_city = @dc, mode_code = @mo, updated_by = @u,
              updated_on = getdate() where manifest_no = @m`,
      { m: manifestNo, ...header(b), u: s(user.userId) }, { tx });
    await writeItems(tx, manifestNo, rows);
    return { manifestNo, message: `Manifest ${manifestNo} updated · ${rows.length} AWB` };
  });
}
