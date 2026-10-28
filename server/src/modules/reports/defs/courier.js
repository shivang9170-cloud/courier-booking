// Courier reports (courier booking copy): the bookings by Cash / Credit, their Cash / Credit summary, and the Forward
// bookings handed to forwarders — by forwarder and AWB by AWB on each manifest (db/dev/70-courier-manifest.sql).
import { query } from '../../../db/index.js';
import { bookedDockets, CLIENT, col, docketBase, groupFilter, MODE, PERIOD } from '../helpers.js';

const SALE_TYPE = { name: 'saleType', label: 'Sale type', type: 'select', options: ['All', 'Cash', 'Credit'], default: 'All' };
const FORWARDER = { name: 'forwarder', label: 'Forwarder', type: 'forwarder' };
const DEST_CITY = { name: 'destCity', label: 'Destination', type: 'destCity' };
const sumOf = (title, key, type) => ({ title, key, agg: 'sum', type });

/**
 * One row per courier booking of the period: the docket (helpers docketBase) with its Cash / Credit, the
 * On Client (a client-master client only), the sender's city and the manifest / forwarder it went on.
 */
function courierBookings(ctx, extra = '1 = 1') {
  return `select d.*, case when d.client_code <> '' then d.client_name else '' end as on_client,
      case when upper(isnull(cb.sale_type, '')) = 'CREDIT' then 'Credit' else 'Cash' end as sale_type,
      gx.consigner_city as origin_city, mi.manifest_no, isnull(fw.name, m.forwarder_code) as forwarder_name
    from (${bookedDockets(ctx, extra)}) d
    join courier_booking cb on cb.docket_no = d.docket_no
    join grn_master gx on gx.docket_no = d.docket_no
    left join courier_manifest_item mi on mi.docket_no = d.docket_no
    left join courier_manifest m on m.manifest_no = mi.manifest_no
    left join courier_forwarder fw on fw.code = m.forwarder_code`;
}

/** the booking filters every courier report shares, as SQL on the courierBookings rows (alias b) */
function bookingWhere(f, ctx) {
  return ctx.pick('b.sale_type', f.saleType, 'st');
}

/** cash / credit split of a booking's total */
const SPLIT = `case when sale_type = 'Cash' then total else 0 end as cash_amount, case when sale_type = 'Credit' then total else 0 end as credit_amount`;

/**
 * One row per AWB on a manifest of the period (manifest date): the manifest (forwarder, destination branch, mode) and the
 * booking it carries.
 */
function manifestItems(ctx, f) {
  const where = [
    'm.manifest_date between @from and @to',
    "(@div = '' or isnull(m.div_code, '') in ('', @div))",
    ctx.pick('m.forwarder_code', f.forwarder, 'fw'),
    ctx.pick('m.dest_city', f.destCity, 'mc'),
    ctx.pick('m.mode_code', f.mode, 'mm'),
  ];
  if (f.manifestNo) { ctx.params.mn = Number(f.manifestNo); where.push('m.manifest_no = @mn'); }
  return `select m.manifest_no, m.manifest_date, m.forwarder_code, isnull(fw.name, m.forwarder_code) as forwarder_name,
      isnull(mc.city_name, m.dest_city) as manifest_dest, isnull(bm.mode_name, m.mode_code) as mode_name,
      mi.docket_no, d.booking_date, d.destination, d.consignee_name, case when d.client_code <> '' then d.client_name else '' end as on_client,
      case when upper(isnull(mi.sale_type, '')) = 'CREDIT' then 'Credit' else 'Cash' end as sale_type,
      mi.pcs, mi.weight, isnull(d.total, 0) as total, case when d.cancelled = 1 then 'Cancelled' else 'Booked' end as status
    from courier_manifest m
    join courier_manifest_item mi on mi.manifest_no = m.manifest_no
    left join courier_forwarder fw on fw.code = m.forwarder_code
    left join city_master mc on mc.city_code = m.dest_city
    left join booking_mode bm on bm.mode_code = m.mode_code
    left join (${docketBase('g.docket_no in (select docket_no from courier_manifest_item)')}) d on d.docket_no = mi.docket_no
   where ${where.join(' and ')}`;
}

const CASH_CREDIT_COLUMNS = [
  col.text('label', 'Group'), col.num('awbs', 'AWBs'), col.num('cash_awbs', 'Cash AWBs'), col.money('cash_amount', 'Cash'),
  col.num('credit_awbs', 'Credit AWBs'), col.money('credit_amount', 'Credit'), col.num('pcs', 'Pcs'), col.wt('charge_weight', 'Chg wt'),
  col.money('total', 'Total'),
];
const CASH_CREDIT_GROUPS = {
  'Sale type': 'sale_type', 'On Client': "isnull(nullif(on_client, ''), '(Walk-in)')",
  Destination: 'destination', Mode: 'mode_name', Forwarder: "isnull(forwarder_name, '(Not manifested)')",
  Day: 'convert(varchar(10), booking_date, 120)', Month: 'convert(varchar(7), booking_date, 120)',
};

export default [
  // ------------------------------------------------------------------ every booking, Cash / Credit
  {
    key: 'courier-booking-register',
    client: true,
    filters: [...PERIOD, SALE_TYPE, CLIENT, MODE,
      { name: 'status', label: 'Status', type: 'select', options: ['All', 'Booked', 'Cancelled'], default: 'Booked' }],
    columns: [
      col.docket('docket_no', 'AWB'), col.date('booking_date', 'Date'), col.text('sale_type', 'Sale type'),
      col.text('on_client', 'On Client'), col.text('consigner_name', 'Sender'), col.text('origin_city', 'Origin'),
      col.text('consignee_name', 'Receiver'), col.text('destination', 'Destination'), col.text('mode_name', 'Mode'), col.num('pcs', 'Pcs'),
      col.wt('actual_weight', 'Actual wt'), col.wt('charge_weight', 'Chg wt'), col.money('freight', 'Freight'), col.money('other', 'Other'),
      col.money('gst', 'GST'), col.money('total', 'Total'), col.money('cash_amount', 'Cash'), col.money('credit_amount', 'Credit'),
      col.text('manifest_no', 'Manifest'), col.text('forwarder_name', 'Forwarder'), col.text('status', 'Status'),
    ],
    kpis: [{ title: 'AWBs', agg: 'count' }, sumOf('Cash', 'cash_amount', 'money'), sumOf('Credit', 'credit_amount', 'money'),
      sumOf('Total', 'total', 'money'), sumOf('Charge weight', 'charge_weight', 'weight')],
    chart: { type: 'line', x: 'booking_date', aggregate: true, series: [{ key: 'cash_amount', label: 'Cash' }, { key: 'credit_amount', label: 'Credit' }] },
    run: (f, ctx) => {
      const status = f.status === 'Booked' ? 'b.cancelled = 0' : f.status === 'Cancelled' ? 'b.cancelled = 1' : '1 = 1';
      return query(
        `with b as (${courierBookings(ctx, ctx.pick('g.booking_mode', f.mode, 'mode'))})
         select top 10001 docket_no, booking_date, sale_type, on_client, consigner_name, origin_city, consignee_name, destination, mode_name,
                pcs, actual_weight, charge_weight, freight, docket_charge + other_charge as other, gst, total, ${SPLIT}, manifest_no, forwarder_name,
                case when cancelled = 1 then 'Cancelled' when manifest_no is not null then 'Manifested' else 'Booked' end as status
           from b where ${status} and ${bookingWhere(f, ctx)}
          order by booking_date desc, docket_no desc`, ctx.params);
    },
  },

  // ------------------------------------------------------------------ Cash / Credit summary
  {
    key: 'courier-cash-credit',
    client: true,
    filters: [...PERIOD, groupFilter(CASH_CREDIT_GROUPS), SALE_TYPE, CLIENT, MODE],
    columns: CASH_CREDIT_COLUMNS,
    kpis: [sumOf('AWBs', 'awbs', 'number'), sumOf('Cash', 'cash_amount', 'money'), sumOf('Credit', 'credit_amount', 'money'), sumOf('Total', 'total', 'money')],
    chart: { type: 'bar', x: 'label', series: [{ key: 'cash_amount', label: 'Cash' }, { key: 'credit_amount', label: 'Credit' }], stacked: true, top: 25 },
    run: async (f, ctx) => {
      const group = CASH_CREDIT_GROUPS[f.groupBy] ?? 'sale_type';
      const byTime = f.groupBy === 'Day' || f.groupBy === 'Month';
      const rows = await query(
        `with b as (${courierBookings(ctx, ctx.pick('g.booking_mode', f.mode, 'mode'))})
         select ${group} as label, count(*) as awbs, sum(case when sale_type = 'Cash' then 1 else 0 end) as cash_awbs,
                sum(case when sale_type = 'Cash' then total else 0 end) as cash_amount, sum(case when sale_type = 'Credit' then 1 else 0 end) as credit_awbs,
                sum(case when sale_type = 'Credit' then total else 0 end) as credit_amount, sum(pcs) as pcs, sum(charge_weight) as charge_weight,
                sum(total) as total
           from b where b.cancelled = 0 and ${bookingWhere(f, ctx)}
          group by ${group} order by ${byTime ? 'label' : 'sum(total) desc'}`, ctx.params);
      // the first column is named after the grouping
      return { rows, columns: [col.text('label', f.groupBy || 'Group'), ...CASH_CREDIT_COLUMNS.slice(1)] };
    },
  },

  // ------------------------------------------------------------------ by forwarder
  {
    key: 'forwarder-summary',
    filters: [...PERIOD, FORWARDER, DEST_CITY, MODE, SALE_TYPE],
    columns: [
      col.text('forwarder_name', 'Forwarder'), col.num('manifests', 'Manifests'), col.num('awbs', 'AWBs'), col.num('pcs', 'Pcs'),
      col.wt('weight', 'Weight'), col.num('cash_awbs', 'Cash AWBs'), col.money('cash_amount', 'Cash'), col.num('credit_awbs', 'Credit AWBs'),
      col.money('credit_amount', 'Credit'), col.money('total', 'Total'),
    ],
    kpis: [sumOf('Manifests', 'manifests', 'number'), sumOf('AWBs', 'awbs', 'number'), sumOf('Weight', 'weight', 'weight'), sumOf('Total', 'total', 'money')],
    chart: { type: 'bar', x: 'forwarder_name', series: [{ key: 'awbs', label: 'AWBs' }], top: 25 },
    run: (f, ctx) => query(
      `with i as (${manifestItems(ctx, f)})
       select forwarder_name, count(distinct manifest_no) as manifests, count(*) as awbs, sum(pcs) as pcs, sum(weight) as weight,
              sum(case when sale_type = 'Cash' then 1 else 0 end) as cash_awbs, sum(case when sale_type = 'Cash' then total else 0 end) as cash_amount,
              sum(case when sale_type = 'Credit' then 1 else 0 end) as credit_awbs, sum(case when sale_type = 'Credit' then total else 0 end) as credit_amount,
              sum(total) as total
         from i where ${ctx.pick('i.sale_type', f.saleType, 'st')}
        group by forwarder_name order by count(*) desc`, ctx.params),
  },

  // ------------------------------------------------------------------ AWB by AWB on the manifests
  {
    key: 'manifest-register',
    filters: [...PERIOD, FORWARDER, DEST_CITY, MODE, SALE_TYPE, { name: 'manifestNo', label: 'Manifest no.', type: 'text' }],
    columns: [
      col.text('manifest_no', 'Manifest'), col.date('manifest_date', 'Manifest date'), col.text('forwarder_name', 'Forwarder'),
      col.text('manifest_dest', 'Destination'), col.text('mode_name', 'Mode'), col.docket('docket_no', 'AWB'), col.date('booking_date', 'Booking date'),
      col.text('destination', 'AWB destination'), col.text('consignee_name', 'Receiver'), col.text('on_client', 'On Client'),
      col.text('sale_type', 'Sale type'), col.num('pcs', 'Pcs'), col.wt('weight', 'Weight'), col.money('cash_amount', 'Cash'),
      col.money('credit_amount', 'Credit'), col.money('total', 'Total'), col.text('status', 'Status'),
    ],
    kpis: [{ title: 'Manifests', key: 'manifest_no', agg: 'countDistinct' }, { title: 'AWBs', agg: 'count' }, sumOf('Pcs', 'pcs', 'number'),
      sumOf('Weight', 'weight', 'weight'), sumOf('Total', 'total', 'money')],
    run: (f, ctx) => {
      if (f.manifestNo && !/^\d{1,9}$/.test(f.manifestNo)) return [];
      return query(
        `with i as (${manifestItems(ctx, f)})
         select top 10001 manifest_no, manifest_date, forwarder_name, manifest_dest, mode_name, docket_no, booking_date, destination, consignee_name,
                on_client, sale_type, pcs, weight, ${SPLIT}, total, status
           from i where ${ctx.pick('i.sale_type', f.saleType, 'st')}
          order by manifest_no desc, docket_no`, ctx.params);
    },
  },
];
