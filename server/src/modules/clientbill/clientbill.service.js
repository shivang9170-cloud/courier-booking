// Client bill (GST) — port of Invoice/Client_Bill_GST.aspx (generate), Client_Bill_Cancel.aspx (cancel) and the bill
// views / prints (Client_Bill_PrintGST, Client_Bill_Print, client_bill_ReportGST, client_bill_Report). ClientBill_dal /
// Invoice_dal (bin/ClassLibrary.dll only).
//
// Courier booking copy (2026-10-28): a client's courier AWBs — those booked with the client as On Client, Cash and Credit —
// booked in a date range, not yet billed, are picked and put on one bill: client_bill (header and totals) +
// client_bill_charge_details (one row per AWB); the AWBs are marked Invoice_status = 'invoicegenerated' with the bill no.
// No branch limits (one branch in this copy) and no Paid / To Pay bills. The bill is finalized as it is generated (its
// voucher books the sale, billstages.service), so it is due for receipt at once; there is no submission / finalize step.
//
// Changes from the page (docs/MIGRATION.md "Client bill"):
//   * the dockets and every amount are re-read on the server — the page saved the amounts posted from its grid;
//   * the bill no. is taken inside the save's transaction (the page worked it out on load / search, so two users could get
//     the same number) and header, rows and docket flags are saved together;
//   * "Amount Mismatch, Plz Modify docket" (docket total ≠ freight + docket charge + other + fuel + GST + after-tax charges)
//     is checked for every docket on save, not only when a box was ticked;
//   * a docket already on another active bill is refused (the page checked client_bill_charge_details per row and returned
//     half-way through the save, leaving the transaction open);
//   * cancel is refused once money is received against the bill, cancels its voucher and frees the dockets for a new bill;
//   * SQL is parameterised (bill no., docket nos. and client were concatenated).
import { query, withTransaction } from '../../db/index.js';
import { badRequest, conflict, HttpError, notFound } from '../../middleware/errors.js';
import { financialYearRange } from '../../utils/legacy.js';
import { finYr } from '../pickup/pickup.service.js';
import { s, n, iso, today, round2 } from '../../utils/values.js';
import { cancelFinalizeVoucher, finalizeBill } from './billstages.service.js';

const STATUS_SQL = `case when cb.client_bill_status is not null then 'Cancelled'
  when cb.Payment_Status = 1 then 'Paid'
  when exists (select 1 from Bill_Receive_Details r where r.Bill_no = cb.bill_no and r.IsCancelled = 0) then 'Part paid'
  when cb.ClientBill_Finalize_status = 'Finalized' then 'Finalized'
  when cb.ClientBill_Summation_status = 'Active' then 'Submitted' else 'Generated' end`;

const PREFIX = 'BL';            // bill no. = BL + branch short code + year + 6 digits
const SERVICE_TYPE = 'Courier';  // Sac_Master: SAC 996812, courier service

const addDays = (ymd, days) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// ------------------------------------------------------------------ lookups

/**
 * GetClients + select_ClientDetails + GetTaxType: the active clients of the division, with the billing address and
 * credit period (due date).
 */
export async function searchClients(user, term) {
  const rows = await query(
    `select top 20 cm.client_Id, cm.client_code, cm.company_name, cm.address, cm.place, cm.credit_period, cm.Gstin_No
       from client_Master cm
      where isnull(cm.is_Active, 1) = 1 and (cm.company_name like @t or cm.client_code like @t)
        and (@div = '' or ',' + isnull(cm.DivCode, '') + ',' like '%,' + @div + ',%')
      order by cm.company_name`,
    { t: `%${term}%`, div: s(user.divCode) });
  return rows.map((r) => ({
    id: Number(r.client_Id), code: s(r.client_code), name: s(r.company_name),
    address: [s(r.address), s(r.place)].filter(Boolean).join(', '), gstin: s(r.Gstin_No), creditPeriod: n(r.credit_period),
  }));
}

async function clientByCode(user, code) {
  const c = (await searchClients(user, code)).find((r) => r.code === code);
  if (!c) throw badRequest('Select a client from the client master');
  return c;
}

// ------------------------------------------------------------------ AWBs to bill

/**
 * The client's courier AWBs (On Client = the client; Cash and Credit) booked in the range, not cancelled, not on an active
 * bill, with an amount (optionally only a list of AWB nos.): each with its Cash / Credit, the manifest and
 * forwarder it went on, sender, receiver and amounts. An AWB whose total does not add up is listed with a problem and
 * cannot be billed.
 */
export async function pendingDockets(user, q) {
  const params = { code: q.clientCode, div: s(user.divCode), from: q.from, to: q.to };
  let list = '';
  if (q.dockets?.length) list = ` and g.docket_no in (${q.dockets.map((d, i) => { params[`d${i}`] = d; return `@d${i}`; }).join(',')})`;
  const rows = await query(
    `select g.docket_no, g.booking_date, isnull(nullif(g.destination, ''), g.destination_branch) as destination, g.consigner_name,
            g.consigner_city, g.consignee_name, g.gstPaidBy, g.StaxBy, isnull(bm.mode_name, g.booking_mode) as mode_name,
            case when upper(isnull(cb.sale_type, '')) = 'CREDIT' then 'Credit' else 'Cash' end as sale_type,
            mi.manifest_no, isnull(fw.name, m.forwarder_code) as forwarder,
            c.pcs, c.charge_weight, c.docket_rate, c.rate_on, c.freight, c.docket_charge, c.other_charge, c.service_tax, c.s_tax,
            c.CGST_Tax, c.CGST_Amt, c.SGST_Tax, c.SGST_Amt, c.charges,
            isnull(o.sour_charge, 0) as fuel, isnull(o.FuelChargePercent, 0) as fuel_per,
            (select isnull(sum(e.Charge_Amount), 0) from docket_charge_entry e where e.Docket_No = g.docket_no and e.IsTax = 1) as after_tax,
            (select string_agg(i.invoice_no, ',') from docket_invoice i where i.docketNo = g.docket_no) as invoices
       from grn_master g
       join courier_booking cb on cb.docket_no = g.docket_no
       cross apply (select top 1 x.* from grn_docket_charge x where x.Docket_No = g.docket_no
                     order by case when isnull(x.branch, g.origin_branch) = g.origin_branch then 0 else 1 end, x.charges desc) c
       left join docket_other_charges o on o.docket = g.docket_no
       left join booking_mode bm on bm.mode_code = g.booking_mode
       left join courier_manifest_item mi on mi.docket_no = g.docket_no
       left join courier_manifest m on m.manifest_no = mi.manifest_no
       left join courier_forwarder fw on fw.code = m.forwarder_code
      where right(g.on_account_of, len(@code) + 1) = ':' + @code
        and isnull(g.Invoice_status, '') = '' and isnull(g.bill_no, '') = ''
        and isnull(g.grn_cancel_status, '') = '' and cast(isnull(g.IsCancel, 0) as varchar(5)) in ('0', 'false')
        and c.charges > 0 and g.booking_date between @from and @to and (@div = '' or g.Division = @div)
        and not exists (select 1 from client_bill_charge_details x join client_bill b on b.bill_no = x.bill_no
                         where x.docket_no = g.docket_no and b.client_bill_status is null) ${list}
      order by g.booking_date, g.docket_no`, params);
  return rows.map((r) => {
    const taxType = s(r.StaxBy) || 'NA';
    const freight = n(r.freight); const docketCharge = n(r.docket_charge); const other = n(r.other_charge); const fuel = n(r.fuel);
    const cgst = taxType === 'GST' ? n(r.CGST_Amt) : 0;
    const sgst = taxType === 'GST' ? n(r.SGST_Amt) : 0;
    const igst = taxType === 'IGST' ? n(r.service_tax) : 0;
    const tax = round2(cgst + sgst + igst);
    const afterTax = n(r.after_tax);
    const total = n(r.charges);
    const reverse = s(r.gstPaidBy) === 'Billing Party';
    const expected = round2(freight + docketCharge + other + fuel + (reverse ? 0 : tax) + afterTax);
    const problems = [];
    // cbSelect_CheckedChanged: "Amount Mismatch, Plz Modify docket !!!"
    if (Math.abs(total - expected) >= 1) problems.push(`amount mismatch (total ${total}, charges ${expected}) — edit the booking`);
    return {
      docketNo: s(r.docket_no), bookingDate: iso(r.booking_date), saleType: s(r.sale_type),
      manifestNo: r.manifest_no === null || r.manifest_no === undefined ? '' : String(r.manifest_no), forwarder: s(r.forwarder),
      sender: s(r.consigner_name), origin: s(r.consigner_city), receiver: s(r.consignee_name), destination: s(r.destination),
      mode: s(r.mode_name), invoiceNos: s(r.invoices), rateOn: s(r.rate_on), packages: n(r.pcs), weight: n(r.charge_weight), rate: n(r.docket_rate),
      freight, docketCharge, otherCharge: other, fuel, fuelPercent: n(r.fuel_per), afterTax,
      other: round2(docketCharge + other + fuel + afterTax),
      taxType, cgstRate: n(r.CGST_Tax), cgst, sgstRate: n(r.SGST_Tax), sgst, igstRate: taxType === 'IGST' ? n(r.s_tax) : 0, igst,
      tax, total, problems,
    };
  });
}

// ------------------------------------------------------------------ create

const sum = (rows, k) => round2(rows.reduce((t, r) => t + (Number(r[k]) || 0), 0));

/** btnsubmit_Click → sp_insert_Client_Bill_Bulk, then finalized (voucher) in the same transaction. */
export async function createBill(user, body) {
  const branch = user.currentBranch.code;
  const now = today();
  if (body.billDate > now) throw badRequest('Bill date should not be greater than current date');
  if (body.billDate < addDays(now, -10)) throw badRequest('Bill date can be at most 10 days back');
  const fy = financialYearRange(user.financialYear);
  if (fy && (body.billDate < fy.from || body.billDate > fy.to)) throw badRequest('Bill date must be in the login financial year');
  if (body.to > body.billDate) throw badRequest('Search to date must not be after the bill date');
  if (new Set(body.dockets).size !== body.dockets.length) throw badRequest('The same AWB is listed twice');
  const client = await clientByCode(user, body.clientCode);
  const dueDate = body.dueDate || addDays(body.billDate, client.creditPeriod);
  if (dueDate < body.billDate) throw badRequest('Bill date should not be greater than due date');

  const found = await pendingDockets(user, { clientCode: client.code, from: body.from, to: body.to, dockets: body.dockets });
  const byNo = new Map(found.map((d) => [d.docketNo, d]));
  const problems = [];
  for (const no of body.dockets) {
    const d = byNo.get(no);
    if (!d) problems.push(`${no}: not an unbilled AWB of this client in the date range`);
    else for (const p of d.problems) problems.push(`${no}: ${p}`);
  }
  if (problems.length) throw new HttpError(422, 'Some AWBs cannot be billed', problems.map((message) => ({ path: 'dockets', message })));
  const rows = body.dockets.map((no) => byNo.get(no));
  // the bill's tax type (print columns, StaxRemark): IGST when any AWB carries IGST, else GST when any carries GST
  const taxKinds = new Set(rows.map((r) => r.taxType));
  const taxType = taxKinds.has('IGST') ? 'IGST' : taxKinds.has('GST') ? 'GST' : 'NA';

  const [b] = await query('select short_code from branch_master where branch_code = @b', { b: branch });
  const shortCode = s(b?.short_code);
  const fyShort = finYr(user.financialYear);
  const sac = (await query('select top 1 Sac_Code from Sac_Master where ServiceType = @t', { t: SERVICE_TYPE }))[0];

  return withTransaction(async (tx) => {
    // GET_AUTO_GENERATED_CODE_FOR_CLIENT_BILL
    const prefix = `${PREFIX}${shortCode}${fyShort}`;
    const [last] = await query(
      `select top 1 bill_no from client_bill with (updlock, holdlock)
        where bill_no like @p + '%' and len(bill_no) = len(@p) + 6 order by bill_no desc`, { p: prefix }, { tx });
    const billNo = `${prefix}${String((last ? Number(s(last.bill_no).slice(-6)) : 0) + 1).padStart(6, '0')}`;
    // the AWBs may not have gone on another bill since they were read
    const taken = await query(
      `select docket_no from grn_master with (updlock, holdlock)
        where docket_no in (select value from string_split(@list, ',')) and (isnull(Invoice_status, '') <> '' or isnull(bill_no, '') <> '')`,
      { list: body.dockets.join(',') }, { tx });
    if (taken.length) throw conflict(`Already billed: ${taken.map((t) => s(t.docket_no)).join(', ')}`);

    const totals = {
      freight: sum(rows, 'freight'), docketCharge: sum(rows, 'docketCharge'), other: sum(rows, 'otherCharge'), fuel: sum(rows, 'fuel'),
      cgst: sum(rows, 'cgst'), sgst: sum(rows, 'sgst'), igst: sum(rows, 'igst'), tax: sum(rows, 'tax'), afterTax: sum(rows, 'afterTax'),
      total: sum(rows, 'total'),
    };
    await query(
      `insert into client_bill(bill_no, bill_date, DueDate, client_Id, client_code, docket_no, Invoice_no, totalfreight, Total_docket_charge,
         Total_other_charge, Furelcharge_Amount, Furelcharge_Per, totalstax, TotCGST, TotSGST, TotIGST, TotAfterTax, totalamount, booking_mode,
         address, origin_branch, Financial_Year, user_id, ShortCode, FinYr, manual_bill_no, remarks, division, docs_enclosed, RateOn,
         BillType, StaxRemark, FromDate, ToDate, SacCode, ServiceType, Bill_Type)
       values (@no, @bd, @due, @cid, @cc, @dockets, @inv, @frt, @dc, @oth, @fuel, 0, @tax, @cgst, @sgst, @igst, @after, @total, '',
         @addr, @branch, @fy, @u, @sc, @fys, '', @rem, @div, '', '', @bt, @taxType, @from, @to, @sac, @st, 'To Be Billed')`,
      {
        no: billNo, bd: body.billDate, due: dueDate, cid: client.id, cc: client.code, dockets: body.dockets.join(','),
        inv: rows.map((r) => r.invoiceNos).filter(Boolean).join(','), frt: totals.freight, dc: totals.docketCharge, oth: totals.other,
        fuel: totals.fuel, tax: totals.tax, cgst: totals.cgst, sgst: totals.sgst, igst: totals.igst, after: totals.afterTax, total: totals.total,
        addr: body.address || client.address, branch, fy: user.financialYear, u: user.userId, sc: shortCode,
        fys: fyShort, rem: body.remarks, div: s(user.divCode), bt: { GST: 2, IGST: 3 }[taxType] ?? 2, taxType, from: body.from, to: body.to,
        sac: s(sac?.Sac_Code), st: SERVICE_TYPE,
      }, { tx });
    for (const r of rows) {
      await query(
        `insert into client_bill_charge_details(bill_no, docket_no, amount, booking_date, package, weight, rate, RateOn, Invoice_no,
           freight_charges, docket_charge, other_charges, Furelcharge_Amount, Furelcharge_Per, stax, CGST_Tax, CGST_Amt, SGST_Tax, SGST_Amt,
           IGST_Tax, IGST_Amt, after_tax, grand_total, Taxtype)
         values (@no, @d, @total, @bd, @p, @w, @rate, @ro, @inv, @frt, @dc, @oth, @fuel, @fp, @tax, @ct, @ca, @st, @sa, @it, @ia, @after, @total, @tt)`,
        {
          no: billNo, d: r.docketNo, total: r.total, bd: r.bookingDate, p: r.packages, w: r.weight, rate: r.rate, ro: r.rateOn, inv: r.invoiceNos,
          frt: r.freight, dc: r.docketCharge, oth: r.otherCharge, fuel: r.fuel, fp: r.fuelPercent, tax: r.tax, ct: r.cgstRate, ca: r.cgst,
          st: r.sgstRate, sa: r.sgst, it: r.igstRate, ia: r.igst, after: r.afterTax, tt: r.taxType,
        }, { tx });
    }
    await query(
      `update grn_master set Invoice_status = 'invoicegenerated', bill_no = @no where docket_no in (select value from string_split(@list, ','))`,
      { no: billNo, list: body.dockets.join(',') }, { tx });
    await query(
      `insert into docket_tracking(docket_no, Operation, Status, EntryDate, UserLog, Origin)
       select value, 'BILL', 'Billed on ' + @no, getdate(), @u, @b from string_split(@list, ',')`,
      { no: billNo, u: user.userId, b: branch, list: body.dockets.join(',') }, { tx });
    await finalizeBill(user, tx, billNo, body.billDate, totals.total);
    return { billNo, dockets: rows.length, totalAmount: totals.total, dueDate, message: `Bill ${billNo} generated for ${rows.length} AWB(s)` };
  });
}

// ------------------------------------------------------------------ list / view

/** Client bill list (Client_Bill_Cancel grid, client_bill_ReportGST): the bills of the login year. */
export async function listBills(user, { from, to, status = 'active', search = '' }) {
  const rows = await query(
    `select cb.bill_no, cb.bill_date, cb.DueDate, cb.client_code, coalesce(cm.company_name, pm.company_name) as company_name, cb.totalamount,
            cb.StaxRemark, cb.user_id,
            (select count(*) from client_bill_charge_details d where d.bill_no = cb.bill_no) as dockets, ${STATUS_SQL} as status
       from client_bill cb left join client_Master cm on cm.client_Id = cb.client_Id
       left join consigner_master pm on pm.consigner_code = cb.client_code and cb.client_Id is null
      where (@div = '' or cb.division = @div) and cb.Financial_Year = @fy
        and cb.bill_date between @from and @to
        and ((@st = 'cancelled' and cb.client_bill_status is not null) or (@st = 'active' and cb.client_bill_status is null))
        and (@q = '' or cb.bill_no like '%' + @q + '%' or coalesce(cm.company_name, pm.company_name) like '%' + @q + '%')
      order by cb.bill_no desc`,
    { div: s(user.divCode), fy: user.financialYear, from, to, st: status, q: search });
  return rows.map((r) => ({
    billNo: s(r.bill_no), billDate: iso(r.bill_date), dueDate: iso(r.DueDate), clientCode: s(r.client_code), clientName: s(r.company_name),
    totalAmount: n(r.totalamount), taxType: s(r.StaxRemark), dockets: n(r.dockets), status: s(r.status), createdBy: s(r.user_id),
  }));
}

/** GetClient_Bill_Detail: header, client, branch and AWB rows (view and print). */
export async function getBill(user, billNo) {
  const [h] = await query(
    `select cb.*, ${STATUS_SQL} as status, coalesce(cm.company_name, pm.company_name) as company_name,
            coalesce(cm.Gstin_No, pm.GSTIN_No) as client_gstin, cm.place, coalesce(cs.state_name, ps.state_name) as client_state,
            b.branch_name, b.address as branch_address, b.phone as branch_phone, b.Branch_Gstin_no, bs.state_name as branch_state
       from client_bill cb
       left join client_Master cm on cm.client_Id = cb.client_Id
       left join city_master cc on cc.city_code = cm.city left join state_master cs on cs.state_code = cc.state_code
       left join consigner_master pm on pm.consigner_code = cb.client_code and cb.client_Id is null
       left join city_master pc on pc.city_name = pm.city or pc.city_code = pm.city left join state_master ps on ps.state_code = pc.state_code
       left join branch_master b on b.branch_code = cb.origin_branch
       left join state_master bs on bs.state_code = b.state_code
      where cb.bill_no = @no and (@div = '' or cb.division = @div)`, { no: billNo, div: s(user.divCode) });
  if (!h) throw notFound(`Bill ${billNo} not found`);
  const rows = await query(
    `select d.*, isnull(nullif(g.destination, ''), g.destination_branch) as destination, g.consignee_name, g.consigner_city as origin,
            case when upper(isnull(cb.sale_type, '')) = 'CREDIT' then 'Credit' else 'Cash' end as sale_type,
            isnull(bm.mode_name, g.booking_mode) as mode_name, g.booking_mode as mode_code,
            isnull(fw.name, m.forwarder_code) as forwarder, mi.manifest_no
       from client_bill_charge_details d
       left join grn_master g on g.docket_no = d.docket_no
       left join courier_booking cb on cb.docket_no = d.docket_no
       left join booking_mode bm on bm.mode_code = g.booking_mode
       left join courier_manifest_item mi on mi.docket_no = d.docket_no
       left join courier_manifest m on m.manifest_no = mi.manifest_no
       left join courier_forwarder fw on fw.code = m.forwarder_code
      where d.bill_no = @no order by d.booking_date, d.docket_no`, { no: billNo });
  return {
    billNo: s(h.bill_no), billDate: iso(h.bill_date), dueDate: iso(h.DueDate), status: s(h.status), taxType: s(h.StaxRemark),
    client: { code: s(h.client_code), name: s(h.company_name), address: s(h.address), gstin: s(h.client_gstin), state: s(h.client_state) },
    branch: { code: s(h.origin_branch), name: s(h.branch_name), address: s(h.branch_address), phone: s(h.branch_phone), gstin: s(h.Branch_Gstin_no), state: s(h.branch_state) },
    serviceType: s(h.ServiceType), sacCode: s(h.SacCode),
    from: iso(h.FromDate), to: iso(h.ToDate), manualBillNo: s(h.manual_bill_no), remarks: s(h.remarks),
    createdBy: s(h.user_id), cancelledBy: s(h.CancelBy),
    totals: {
      freight: n(h.totalfreight), docketCharge: n(h.Total_docket_charge), other: n(h.Total_other_charge), fuel: n(h.Furelcharge_Amount),
      cgst: n(h.TotCGST), sgst: n(h.TotSGST), igst: n(h.TotIGST), tax: n(h.totalstax), afterTax: n(h.TotAfterTax), total: n(h.totalamount),
    },
    dockets: rows.map((r) => ({
      docketNo: s(r.docket_no), bookingDate: iso(r.booking_date), saleType: s(r.sale_type), origin: s(r.origin), destination: s(r.destination),
      receiver: s(r.consignee_name), invoiceNos: s(r.Invoice_no), mode: s(r.mode_name), modeCode: s(r.mode_code),
      forwarder: s(r.forwarder), manifestNo: r.manifest_no == null ? '' : String(r.manifest_no), packages: n(r.package), weight: n(r.weight),
      freight: n(r.freight_charges), docketCharge: n(r.docket_charge), otherCharge: n(r.other_charges), fuel: n(r.Furelcharge_Amount),
      cgst: n(r.CGST_Amt), sgst: n(r.SGST_Amt), igst: n(r.IGST_Amt), afterTax: n(r.after_tax), total: n(r.grand_total),
    })),
  };
}

// ------------------------------------------------------------------ cancel

/**
 * Client_Bill_Cancel: INSERT_INTO_CLIENT_BILL_CANCEL(_DETAIL) + client_bill_Cancel — refused once money is received against
 * the bill; its finalize voucher is cancelled and the AWBs can be billed again.
 */
export async function cancelBill(user, billNo, remarks) {
  const bill = await getBill(user, billNo);
  if (bill.status === 'Cancelled') throw conflict('Bill No. already cancelled');
  if (['Part paid', 'Paid'].includes(bill.status)) throw conflict(`Money is received against bill ${billNo}; cancel the receipt first`);
  const [h] = await query('select client_Id, docket_no from client_bill where bill_no = @no', { no: billNo });
  await withTransaction(async (tx) => {
    await query(
      `insert into client_bill_cancel(cancel_bill_no, cancel_bill_date, cancel_bill_time, client_Id, totalamount, docket_no, CancelBy,
         billCancel_Remarks, origin_branch, division, Financial_Year)
       values (@no, cast(getdate() as date), convert(varchar(5), getdate(), 108), @cid, @amt, @dockets, @u, @rem, @b, @div, @fy)`,
      { no: billNo, cid: h.client_Id, amt: bill.totals.total, dockets: s(h.docket_no), u: user.userId, rem: remarks,
        b: user.currentBranch.code, div: s(user.divCode), fy: user.financialYear }, { tx });
    await query("update client_bill set client_bill_status = 'bill_cancel', CancelBy = @u, CancelDate = getdate() where bill_no = @no",
      { u: user.userId, no: billNo }, { tx });
    await query("update client_bill_charge_details set client_bill_status = 'bill_cancel' where bill_no = @no", { no: billNo }, { tx });
    await query("update grn_master set Invoice_status = null, bill_no = null where bill_no = @no", { no: billNo }, { tx });
    await cancelFinalizeVoucher(tx, billNo);
    await query(
      `insert into docket_tracking(docket_no, Operation, Status, EntryDate, UserLog)
       select docket_no, 'BILL', 'Bill ' + @no + ' cancelled', getdate(), @u from client_bill_charge_details where bill_no = @no`,
      { no: billNo, u: user.userId }, { tx });
  });
  return { billNo, message: 'Bill cancelled successfully' };
}
