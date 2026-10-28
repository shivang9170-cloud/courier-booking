// Client bill finalize — the voucher that books a bill's sale (port of Bill_Finalized.aspx's insert_Bill_Finalized).
// Courier booking copy (2026-10-28): there is no submission / finalize screen; a bill is finalized as it is generated
// (clientbill.service createBill) and the voucher is cancelled with the bill. Bill receipt (billreceive.service) credits
// the same receivable ledger.
//
//   voucher = bill no., mode 'Bill Finalized': Dr the client's BILLED ledger (total) / Cr OUTPUT CGST, SGST, IGST /
//   Cr FREIGHT INCOME (taxable); ClientBill_Finalize_status = 'Finalized'. (The legacy voucher was Dr BILLED / Cr UNBILLED,
//   which assumed docket booking had already credited income; nothing does that, so income never showed.)
import { query } from '../../db/index.js';
import { conflict } from '../../middleware/errors.js';
import { s, n, round2 } from '../../utils/values.js';
import { ensureLedger } from '../books/posting.js';

const findLedger = async (user, name, tx) => (await query(
  `select top 1 LedgerCode from tblAccountLedger where LedgerName = @n and Financial_Year = @fy and (@div = '' or Division = @div)
      and isnull(IsActive, 1) = 1`, { n: name, fy: user.financialYear, div: s(user.divCode) }, { tx }))[0];

/**
 * The ledgers a bill moves between ("<ledger> not found!." otherwise):
 *   To Be Billed — receivable = the client's BILLED ledger, counter = its UNBILLED ledger (Bill_Finalized);
 *   Paid / To Pay — receivable = the client's BILLED ledger when the party is a client ("client wise"), else
 *     "PAID / TOPAY BOOKING PENDING COLLECTION"; counter = "PAID / TOPAY RECOVERY :<branch name> :<branch code>"
 *     (PaidAndTopayBill_Finalized). Finalize posts Dr receivable / Cr counter; a receipt credits the receivable.
 */
export async function billLedgers(user, billNo, tx) {
  const [c] = await query(
    `select cb.Bill_Type, cb.origin_branch, b.branch_name, cm.client_code, cm.company_name, cm.billed_ledger_name, cm.unbilled_ledger_name
       from client_bill cb left join client_Master cm on cm.client_Id = cb.client_Id left join branch_master b on b.branch_code = cb.origin_branch
      where cb.bill_no = @no`, { no: billNo }, { tx });
  const billType = s(c?.Bill_Type) || 'To Be Billed';
  // AutoBindLedger names: "<NAME> :<CODE>:<BRANCH NAME>:<BRANCH CODE> :BILLED"
  const base = `${s(c?.company_name)} :${s(c?.client_code)}:${s(c?.branch_name)}:${s(c?.origin_branch)}`.toUpperCase();
  const billedName = s(c?.billed_ledger_name) || `${base} :BILLED`;
  let receivableName; let counterName;
  if (billType === 'To Be Billed') {
    receivableName = billedName;
    counterName = s(c?.unbilled_ledger_name) || `${base} :UNBILLED`;
  } else {
    const kind = billType === 'Paid' ? 'PAID' : 'TOPAY';
    receivableName = c?.client_code && (await findLedger(user, billedName, tx)) ? billedName : `${kind} BOOKING PENDING COLLECTION`;
    counterName = `${kind} RECOVERY :${s(c?.branch_name)} :${s(c?.origin_branch)}`;
  }
  const [receivable, counter] = [await findLedger(user, receivableName, tx), await findLedger(user, counterName, tx)];
  const missing = [];
  if (!receivable) missing.push(`${receivableName} not found`);
  return { billType, receivable: s(receivable?.LedgerCode), counter: s(counter?.LedgerCode), receivableName, missing };
}

/**
 * The finalize voucher: Dr the receivable (bill total) / Cr OUTPUT CGST, SGST, IGST (tax) / Cr FREIGHT INCOME (the rest).
 * Income and tax ledgers are created in Direct Income / Duties & Taxes when the year has none.
 */
async function finalizeLines(user, tx, billNo, receivable, total) {
  const [b] = await query('select isnull(TotCGST, 0) as c, isnull(TotSGST, 0) as sg, isnull(TotIGST, 0) as i from client_bill where bill_no = @no',
    { no: billNo }, { tx });
  let tax = [['OUTPUT CGST', round2(n(b?.c))], ['OUTPUT SGST', round2(n(b?.sg))], ['OUTPUT IGST', round2(n(b?.i))]].filter(([, a]) => a > 0);
  if (tax.reduce((a, [, x]) => a + x, 0) > total) tax = [];   // bad tax figures: book it all as income rather than an unbalanced voucher
  const lines = [{ code: receivable, dr: total, cr: 0 }];
  for (const [name, amt] of tax) {
    lines.push({ code: await ensureLedger(user, tx, { name, section: 'TAXES', type: 'Liability', drcr: 'CR' }), dr: 0, cr: amt });
  }
  const income = round2(total - tax.reduce((a, [, x]) => a + x, 0));
  if (income > 0) lines.push({ code: await ensureLedger(user, tx, { name: 'FREIGHT INCOME', section: 'DIRECT_INC', type: 'Income', drcr: 'CR' }), dr: 0, cr: income });
  return lines;
}

/**
 * Finalizes a bill inside the transaction that generates it: status + voucher dated the bill date. The client's BILLED
 * ledger is created in Sundry Debtors when the year has none, so a new client can be billed straight away.
 */
export async function finalizeBill(user, tx, billNo, date, total) {
  const l = await billLedgers(user, billNo, tx);
  const receivable = l.receivable || await ensureLedger(user, tx, { name: l.receivableName, section: 'DEBTORS', type: 'CLIENT', drcr: 'DR' });
  const res = await query(
    `update client_bill set ClientBill_Finalize_status = 'Finalized', ClientBill_Finalize_date = @d
      where bill_no = @no and client_bill_status is null and ClientBill_Finalize_status is null;
     select @@rowcount as n`, { d: date, no: billNo }, { tx });
  if (!n(res[0]?.n)) throw conflict(`Bill ${billNo} was changed by someone else`);
  for (const line of await finalizeLines(user, tx, billNo, receivable, round2(total))) {
    await query(
      `insert into tblAccountTrasaction(LedgerCode, Dr, Cr, CreatedDate, VoucherNo, Mode, Entry, Financial_Year, Division)
       values (@l, @dr, @cr, @d, @no, 'Bill Finalized', 'Ledger', @fy, @div)`,
      { l: line.code, dr: line.dr, cr: line.cr, d: date, no: billNo, fy: user.financialYear, div: s(user.divCode) }, { tx });
  }
}

/** Cancels the finalize voucher of a bill being cancelled (its lines are kept, marked cancelled). */
export async function cancelFinalizeVoucher(tx, billNo) {
  await query("update tblAccountTrasaction set IsCancelled = 1 where VoucherNo = @no and Mode = 'Bill Finalized' and isnull(IsCancelled, 0) = 0",
    { no: billNo }, { tx });
}
