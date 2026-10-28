// Analytics dashboard (courier booking copy, the admin's only) — replaces default.aspx / MainDashboard.aspx's few counters, in
// two sections: courier (the AWBs booked: Cash / Credit, manifests, clients, destinations) and billing (client
// bills and receipts). Every dataset is read-only and filtered by the login division and a date range. Each function returns
// the data for one tab.
import { query } from '../../db/index.js';
import { s, n, iso, today, round2 } from '../../utils/values.js';

const params = (user, q) => ({
  from: q.from, to: q.to, div: s(user.divCode), br: q.scope === 'branch' ? user.currentBranch.code : '',
});
const num = (rows, keys) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, keys.includes(k) ? round2(n(v)) : (v instanceof Date ? iso(v) : v)])));
const q = (sql, p, keys = []) => query(sql, p).then((rows) => num(rows, keys));
const days = (from, to) => Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
const shift = (d, by) => new Date(new Date(d).getTime() + by * 86400000).toISOString().slice(0, 10);
const MONTH = "convert(varchar(7), %s, 120)";
const month = (col) => MONTH.replace('%s', col);

// ------------------------------------------------------------------ courier bookings

/**
 * One row per courier booking (AWB, db/dev/62-courier-booking.sql): Cash / Credit, DOX / NONDOX, the On Client
 * (a client-master client only, as in the courier reports), its total and the manifest / forwarder it went on.
 * period false: any booking date (the AWBs still waiting for a manifest).
 */
const AWB = (period = true) => `select g.docket_no, cast(g.booking_date as date) as booking_date,
    case when g.DocsNoneDocs = '1' then 'DOX' else 'NONDOX' end as doc_type, isnull(bm.mode_name, g.booking_mode) as mode_name,
    isnull(nullif(g.destination, ''), g.destination_branch) as destination, g.consignee_name, isnull(try_cast(g.IsCancel as int), 0) as cancelled,
    case when charindex(':', isnull(g.on_account_of, '')) > 0 then left(g.on_account_of, charindex(':', g.on_account_of) - 1) else '' end as on_client,
    case when mi.manifest_no is null then 'Not manifested yet' else 'Manifested' end as manifest_status,
    case when upper(isnull(cb.sale_type, '')) = 'CREDIT' then 'Credit' else 'Cash' end as sale_type,
    isnull(c.pcs, 0) as pcs, isnull(c.charge_weight, 0) as wt, isnull(c.charges, 0) as amount,
    mi.manifest_no, isnull(fw.name, m.forwarder_code) as forwarder
  from grn_master g
  join courier_booking cb on cb.docket_no = g.docket_no
  outer apply (select top 1 x.pcs, x.charge_weight, x.charges from grn_docket_charge x where x.Docket_No = g.docket_no
                order by case when isnull(x.branch, g.origin_branch) = g.origin_branch then 0 else 1 end) c
  left join booking_mode bm on bm.mode_code = g.booking_mode
  left join courier_manifest_item mi on mi.docket_no = g.docket_no
  left join courier_manifest m on m.manifest_no = mi.manifest_no
  left join courier_forwarder fw on fw.code = m.forwarder_code
 where (@div = '' or g.Division = @div)${period ? ' and g.booking_date between @from and @to' : ''}`;
const live = 'cancelled = 0';
const PENDING = `${live} and manifest_no is null`;
const WEIGHT_BANDS = [[0.5, '0–0.5 kg'], [1, '0.5–1 kg'], [2, '1–2 kg'], [5, '2–5 kg'], [10, '5–10 kg'], [25, '10–25 kg'], [50, '25–50 kg']];
const WEIGHT_BAND = `case ${WEIGHT_BANDS.map(([max, label]) => `when wt <= ${max} then '${label}'`).join(' ')} else '50 kg +' end`;
const WEIGHT_ORDER = `case ${WEIGHT_BANDS.map(([max], i) => `when wt <= ${max} then ${i + 1}`).join(' ')} else ${WEIGHT_BANDS.length + 1} end`;

async function awbKpis(p) {
  const [k] = await query(
    `with a as (${AWB()}) select count(*) as awbs, sum(cancelled) as cancelled,
       sum(case when ${live} then amount else 0 end) as amount, sum(case when ${live} then wt else 0 end) as weight,
       sum(case when ${live} then pcs else 0 end) as pcs,
       sum(case when ${live} and sale_type = 'Cash' then amount else 0 end) as cash, sum(case when ${live} and sale_type = 'Cash' then 1 else 0 end) as cash_awbs,
       sum(case when ${live} and sale_type = 'Credit' then amount else 0 end) as credit, sum(case when ${live} and sale_type = 'Credit' then 1 else 0 end) as credit_awbs,
       sum(case when ${live} and manifest_no is not null then 1 else 0 end) as manifested,
       count(distinct case when ${live} and on_client <> '' then on_client end) as clients from a`, p);
  const [m] = await query(
    `select count(*) as manifests from courier_manifest
      where manifest_date between @from and @to and (@div = '' or isnull(div_code, '') in ('', @div))`, p);
  return {
    awbs: n(k.awbs), cancelled: n(k.cancelled), live: n(k.awbs) - n(k.cancelled), amount: round2(n(k.amount)), weight: round2(n(k.weight)),
    pcs: n(k.pcs), cash: round2(n(k.cash)), cashAwbs: n(k.cash_awbs), credit: round2(n(k.credit)), creditAwbs: n(k.credit_awbs),
    manifested: n(k.manifested), clients: n(k.clients), manifests: n(m.manifests),
  };
}

export async function courier(user, qs) {
  const p = params(user, qs);
  const len = days(p.from, p.to);
  const prev = { ...p, from: shift(p.from, -len), to: shift(p.from, -1) };
  // the fixed pairs (Cash / Credit, Manifested / Not manifested yet, DOX / NONDOX) in name order, so each keeps its colour on every chart
  const mix = (col, order = 'count(*) desc') => q(`with a as (${AWB()}) select ${col} as name, count(*) as awbs, sum(amount) as amount from a where ${live}
     group by ${col} order by ${order}`, p, ['amount']);
  const clients = (period) => q(`with a as (${AWB()}) select on_client as name, count(*) as awbs, sum(amount) as amount, sum(wt) as weight
     from a where ${live} and on_client <> '' group by on_client order by sum(amount) desc`, period, ['amount', 'weight']);
  const [cur, before, pending, daily, saleTypes, manifestStatus, docTypes, modes, clientsNow, clientsBefore, destinations, forwarders, weightBands] = await Promise.all([
    awbKpis(p), awbKpis(prev),
    query(`with a as (${AWB(false)}) select count(*) as awbs, isnull(sum(amount), 0) as amount, min(booking_date) as oldest from a where ${PENDING}`, p),
    q(`with a as (${AWB()}) select booking_date as date, count(*) as awbs, sum(amount) as amount,
         sum(case when sale_type = 'Cash' then amount else 0 end) as cash, sum(case when sale_type = 'Credit' then amount else 0 end) as credit
         from a where ${live} group by booking_date order by booking_date`, p, ['amount', 'cash', 'credit']),
    mix('sale_type', 'name'), mix('manifest_status', 'name'), mix('doc_type', 'name'), mix('mode_name'),
    clients(p), clients(prev),
    q(`with a as (${AWB()}) select destination as name, count(*) as awbs, sum(amount) as amount, sum(wt) as weight from a where ${live}
         group by destination order by count(*) desc`, p, ['amount', 'weight']),
    q(`with a as (${AWB()}) select isnull(forwarder, 'Not manifested yet') as name, count(*) as awbs, sum(wt) as weight from a
        where ${live} group by isnull(forwarder, 'Not manifested yet') order by count(*) desc`, p, ['weight']),
    q(`with a as (${AWB()}) select ${WEIGHT_BAND} as band, min(${WEIGHT_ORDER}) as o, count(*) as awbs, sum(amount) as amount from a
        where ${live} group by ${WEIGHT_BAND} order by 2`, p, ['amount']),
  ]);
  const backlog = { awbs: n(pending[0]?.awbs), amount: round2(n(pending[0]?.amount)), oldest: pending[0]?.oldest ? iso(pending[0].oldest) : null };

  // insights: plain-language findings worked out from the numbers
  const insights = [];
  const inr = (v) => `₹ ${v.toLocaleString('en-IN')}`;
  const pct = (a, b) => (b ? round2(((a - b) / b) * 100) : null);
  const g = pct(cur.amount, before.amount);
  if (g !== null) insights.push({ type: g >= 0 ? 'good' : 'bad', text: `Booking amount is ${g >= 0 ? 'up' : 'down'} ${Math.abs(g)}% on the previous ${len} days (${inr(cur.amount)} vs ${inr(before.amount)}).` });
  if (cur.amount) insights.push({ type: 'info', text: `Cash ${round2((cur.cash / cur.amount) * 100)}% (${inr(cur.cash)}) and Credit ${round2((cur.credit / cur.amount) * 100)}% (${inr(cur.credit)}) of the amount booked.` });
  if (backlog.awbs) insights.push({ type: 'bad', text: `${backlog.awbs} AWB(s) are not on a manifest yet — the oldest booked on ${backlog.oldest}.` });
  const total = clientsNow.reduce((t, c) => t + c.amount, 0);
  if (clientsNow[0] && total) insights.push({ type: 'info', text: `Top On Client ${clientsNow[0].name} brings ${round2((clientsNow[0].amount / total) * 100)}% of the On Client amount.` });
  const prevTotal = clientsBefore.reduce((t, c) => t + c.amount, 0);
  // only clients that mattered before (≥ 2 % of the previous period's amount), so a one-off booking is not reported as lost
  const lost = clientsBefore.filter((c) => c.amount >= prevTotal * 0.02 && !clientsNow.some((x) => x.name === c.name));
  if (lost.length) insights.push({ type: 'bad', text: `${lost.length} regular client(s) of the previous period have not booked in this one: ${lost.slice(0, 3).map((c) => c.name).join(', ')}.` });
  if (destinations[0]) insights.push({ type: 'info', text: `Top destination: ${destinations[0].name} with ${destinations[0].awbs} AWB(s).` });
  const busiest = daily.reduce((m, d) => (d.awbs > (m?.awbs ?? 0) ? d : m), null);
  if (busiest) insights.push({ type: 'info', text: `Busiest day: ${busiest.date} with ${busiest.awbs} AWB(s).` });
  return {
    range: { from: p.from, to: p.to, prevFrom: prev.from, prevTo: prev.to, days: len },
    kpis: cur, previous: before, pending: backlog, daily, saleTypes, manifestStatus, docTypes, modes, clients: clientsNow, destinations, forwarders, weightBands, insights,
  };
}

// ------------------------------------------------------------------ billing and money

const BILL = `select cb.*, isnull(r.settled, 0) as settled, r.last_receipt,
    case when cb.client_bill_status is not null then 'Cancelled' when cb.Payment_Status = 1 then 'Paid' when isnull(r.settled, 0) > 0 then 'Part paid'
         when cb.ClientBill_Finalize_status = 'Finalized' then 'Finalized' when cb.ClientBill_Summation_status = 'Active' then 'Submitted' else 'Generated' end as status
  from client_bill cb
  outer apply (select sum(x.Settled) as settled, max(h.Receive_Date) as last_receipt from Bill_Receive_Details x join Bill_Receive h on h.BR_No = x.BR_No
                where x.Bill_no = cb.bill_no and x.IsCancelled = 0) r
 where (@div = '' or cb.division = @div) and (@br = '' or cb.origin_branch = @br)`;

export async function billing(user, qs) {
  const p = params(user, qs);
  const t = { ...p, today: today() };
  const [billedMonthly, collectedMonthly, statuses, ageing, outstandingClients, modes, tdsMonthly, lags, billSizes] = await Promise.all([
    q(`with b as (${BILL}) select ${month('bill_date')} as month, count(*) as bills, sum(totalamount) as billed from b
         where bill_date between @from and @to and status <> 'Cancelled' group by ${month('bill_date')} order by 1`, p, ['billed']),
    q(`select ${month('Receive_Date')} as month, sum(Receive_Amount) as received, sum(isnull(TDS, 0)) as tds, count(*) as receipts from Bill_Receive
         where Receive_Date between @from and @to and IsCancelled = 0 and (@div = '' or Division = @div) and (@br = '' or Branch = @br)
        group by ${month('Receive_Date')} order by 1`, p, ['received', 'tds']),
    q(`with b as (${BILL}) select status as name, count(*) as bills, sum(totalamount) as amount from b where bill_date between @from and @to
         group by status order by 3 desc`, p, ['amount']),
    q(`with b as (${BILL}) select bucket, min(o) as o, count(*) as bills, sum(due) as amount from (select totalamount - settled as due,
         case when datediff(day, isnull(DueDate, bill_date), @today) <= 0 then 'Not due' when datediff(day, isnull(DueDate, bill_date), @today) <= 30 then '1–30 days overdue'
              when datediff(day, isnull(DueDate, bill_date), @today) <= 60 then '31–60 days' when datediff(day, isnull(DueDate, bill_date), @today) <= 90 then '61–90 days'
              else '90+ days' end as bucket,
         case when datediff(day, isnull(DueDate, bill_date), @today) <= 0 then 1 when datediff(day, isnull(DueDate, bill_date), @today) <= 30 then 2
              when datediff(day, isnull(DueDate, bill_date), @today) <= 60 then 3 when datediff(day, isnull(DueDate, bill_date), @today) <= 90 then 4 else 5 end as o
         from b where status not in ('Cancelled', 'Paid') and totalamount - settled > 0) x group by bucket order by o`, t, ['amount']),
    q(`with b as (${BILL}) select isnull(c.company_name, b.client_code) as name, count(*) as bills, sum(b.totalamount - b.settled) as due,
         max(datediff(day, isnull(b.DueDate, b.bill_date), @today)) as oldest from b left join client_Master c on c.client_code = b.client_code
        where b.status not in ('Cancelled', 'Paid') and b.totalamount - b.settled > 0 group by isnull(c.company_name, b.client_code) order by 3 desc`, t, ['due']),
    q(`select isnull(Paymentmode, Receive_mode) as name, count(*) as receipts, sum(Receive_Amount) as amount from Bill_Receive
         where Receive_Date between @from and @to and IsCancelled = 0 and (@div = '' or Division = @div) and (@br = '' or Branch = @br)
        group by isnull(Paymentmode, Receive_mode) order by 3 desc`, p, ['amount']),
    q(`select ${month('Receive_Date')} as month, sum(isnull(TDS, 0)) as tds, sum(isnull(Deduction, 0)) as deduction from Bill_Receive
         where Receive_Date between @from and @to and IsCancelled = 0 and (@div = '' or Division = @div) and (@br = '' or Branch = @br)
        group by ${month('Receive_Date')} order by 1`, p, ['tds', 'deduction']),
    q(`with b as (${BILL}) select avg(cast(datediff(day, ToDate, bill_date) as float)) as days_to_bill,
         avg(case when last_receipt is not null and status = 'Paid' then cast(datediff(day, bill_date, last_receipt) as float) end) as days_to_collect
         from b where bill_date between @from and @to and status <> 'Cancelled'`, p, ['days_to_bill', 'days_to_collect']),
    q(`with b as (${BILL}) select band, min(o) as o, count(*) as bills from (select
         case when totalamount < 10000 then '< 10k' when totalamount < 25000 then '10k–25k' when totalamount < 50000 then '25k–50k'
              when totalamount < 100000 then '50k–1L' else '1L +' end as band,
         case when totalamount < 10000 then 1 when totalamount < 25000 then 2 when totalamount < 50000 then 3 when totalamount < 100000 then 4 else 5 end as o
         from b where bill_date between @from and @to and status <> 'Cancelled') x group by band order by o`, p),
  ]);
  const months = [...new Set([...billedMonthly.map((r) => r.month), ...collectedMonthly.map((r) => r.month)])].sort();
  const billedVsCollected = months.map((m) => ({
    month: m, billed: billedMonthly.find((r) => r.month === m)?.billed ?? 0,
    collected: round2((collectedMonthly.find((r) => r.month === m)?.received ?? 0) + (collectedMonthly.find((r) => r.month === m)?.tds ?? 0)),
  }));
  return { billedVsCollected, statuses, ageing, outstandingClients, modes, tdsMonthly, lags: lags[0] ?? {}, billSizes };
}

// ------------------------------------------------------------------ drill-down: the records behind any number on the dashboard
// kind + filters ({ column: value }) → { columns, rows, total }. Only the columns listed in each kind can be filtered on; the computed
// columns use the same expressions as the charts, so clicking a bar returns exactly the records it counts.
const MONEY = 'money'; const DATE = 'date'; const NUM = 'number';
const DRILL = {
  awbs: {
    sql: `with a as (${AWB(false)}), e as (select a.*, ${month('a.booking_date')} as month, ${WEIGHT_BAND} as weight_band,
        isnull(a.forwarder, 'Not manifested yet') as forwarder_n,
        case when ${PENDING} then 1 else 0 end as pending,
        case when a.cancelled = 1 then 'Cancelled' when a.manifest_no is not null then 'Manifested' else 'Booked' end as status from a)`,
    from: 'e', order: 'e.booking_date desc, e.docket_no desc', date: 'e.booking_date',
    filters: ['date:booking_date', 'month', 'sale_type', 'manifest_status', 'doc_type', 'mode_name', 'on_client', 'destination', 'forwarder_n', 'weight_band', 'pending', 'cancelled'],
    select: 'e.docket_no, e.booking_date, e.sale_type, e.doc_type, e.on_client, e.consignee_name, e.destination, e.mode_name, e.pcs, e.wt, e.amount, e.manifest_no, e.forwarder, e.status',
    columns: [['docket_no', 'AWB'], ['booking_date', 'Date', DATE], ['sale_type', 'Sale type'], ['doc_type', 'Type'],
      ['on_client', 'On Client'], ['consignee_name', 'Receiver'], ['destination', 'Destination'], ['mode_name', 'Mode'], ['pcs', 'Pcs', NUM],
      ['wt', 'Chg wt', NUM], ['amount', 'Amount', MONEY], ['manifest_no', 'Manifest'], ['forwarder', 'Forwarder'], ['status', 'Status', 'tag']],
  },
  bills: {
    sql: `with b as (${BILL}), e as (select b.*, ${month('b.bill_date')} as month, isnull(c.company_name, b.client_code) as client_name,
        b.totalamount - b.settled as due, datediff(day, isnull(b.DueDate, b.bill_date), @today) as overdue,
        case when b.status not in ('Cancelled', 'Paid') and b.totalamount - b.settled > 0 then 1 else 0 end as outstanding,
        case when datediff(day, isnull(b.DueDate, b.bill_date), @today) <= 0 then 'Not due' when datediff(day, isnull(b.DueDate, b.bill_date), @today) <= 30 then '1–30 days overdue'
             when datediff(day, isnull(b.DueDate, b.bill_date), @today) <= 60 then '31–60 days' when datediff(day, isnull(b.DueDate, b.bill_date), @today) <= 90 then '61–90 days'
             else '90+ days' end as overdue_bucket,
        case when b.totalamount < 10000 then '< 10k' when b.totalamount < 25000 then '10k–25k' when b.totalamount < 50000 then '25k–50k'
             when b.totalamount < 100000 then '50k–1L' else '1L +' end as size_band
      from b left join client_Master c on c.client_code = b.client_code)`,
    from: 'e', order: 'e.bill_date desc, e.bill_no desc', date: 'e.bill_date',
    filters: ['month', 'status', 'client_name', 'outstanding', 'overdue_bucket', 'size_band'],
    select: 'e.bill_no, e.bill_date, e.DueDate, e.client_name, e.Bill_Type, e.totalamount, e.settled, e.due, e.status, e.overdue',
    columns: [['bill_no', 'Bill no.', 'bill'], ['bill_date', 'Bill date', DATE], ['DueDate', 'Due', DATE], ['client_name', 'Client'], ['Bill_Type', 'Type'],
      ['totalamount', 'Amount', MONEY], ['settled', 'Received', MONEY], ['due', 'Balance', MONEY], ['status', 'Status', 'tag'], ['overdue', 'Days overdue', NUM]],
  },
  receipts: {
    sql: `with e as (select r.*, ${month('r.Receive_Date')} as month, isnull(r.Paymentmode, r.Receive_mode) as mode_n,
        case when r.Receive_mode = 'Cash' then 'Cash' else 'Bank' end as cash_bank, isnull(c.company_name, r.Client_Code) as client_name
      from Bill_Receive r left join client_Master c on c.client_code = r.Client_Code
      where r.IsCancelled = 0 and (@div = '' or r.Division = @div) and (@br = '' or r.Branch = @br))`,
    from: 'e', order: 'e.Receive_Date desc', date: 'e.Receive_Date', filters: ['month', 'mode_n', 'cash_bank', 'client_name'],
    select: 'e.BR_No, e.Receive_Date, e.client_name, e.mode_n, e.ChequeNo, e.Receive_Amount, e.TDS, e.Deduction, e.Branch',
    columns: [['BR_No', 'Receipt'], ['Receive_Date', 'Date', DATE], ['client_name', 'Client'], ['mode_n', 'Mode'], ['ChequeNo', 'Cheque'],
      ['Receive_Amount', 'Received', MONEY], ['TDS', 'TDS', MONEY], ['Deduction', 'Deduction', MONEY], ['Branch', 'Branch']],
  },
};

export async function drill(user, qs) {
  const k = DRILL[qs.kind];
  if (!k) return { columns: [], rows: [], total: 0 };
  const p = { ...params(user, qs), today: today() };
  const where = [];
  const allowed = new Map(k.filters.map((f) => { const [key, col] = f.split(':'); return [key, col ?? key]; }));
  let i = 0;
  for (const [key, value] of Object.entries(qs.filters ?? {})) {
    if (!allowed.has(key)) continue;
    const name = `f${i++}`;
    p[name] = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    where.push(value === null ? `e.${allowed.get(key)} is null` : `e.${allowed.get(key)} = @${name}`);
  }
  if (qs.kind === 'awbs' && !('cancelled' in (qs.filters ?? {})) && !qs.withCancelled) where.push('e.cancelled = 0');
  if (k.date && !qs.allDates) where.push(`${k.date} between @from and @to`);
  const cond = where.length ? `where ${where.join(' and ')}` : '';
  const sql = `${k.sql} select count(*) over () as total_rows, ${k.select} from ${k.from} ${cond} order by ${k.order} offset 0 rows fetch next 2000 rows only`;
  const rows = await query(sql, p);
  const money = k.columns.filter((c) => [MONEY, NUM].includes(c[2])).map((c) => c[0]);
  return {
    columns: k.columns.map(([key, title, type]) => ({ key, title, type: type ?? 'text' })),
    rows: num(rows, money).map(({ total_rows: _t, ...r }) => r),
    total: n(rows[0]?.total_rows),
  };
}
