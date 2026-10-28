// Courier booking (CourierBookingPage.jsx): its form values ⇄ the docket API body (docket.schema.js, with `courier`).
// A courier booking is a docket: the screen's boxes map onto the docket's fields, and what only a courier booking has
// goes in `courier` (courier_booking / courier_booking_piece).
import dayjs from 'dayjs';

export const VAS = [
  { value: 'NORMAL', label: 'NORMAL' }, { value: 'TOPAY', label: 'TOPAY' }, { value: 'COD', label: 'COD' }, { value: 'TOPAY+COD', label: 'TOPAY+COD' },
];
export const SALE_TYPES = ['CASH', 'CREDIT', 'FOC'];
export const SOURCES = [
  { value: 'B', label: 'B · Branch' }, { value: 'C', label: 'C · Customer pickup' }, { value: 'D', label: 'D · Drop at counter' }, { value: 'V', label: 'V · Franchise' },
];
export const ROUTE_TYPES = [{ value: 'M', label: 'M · Metro' }, { value: 'S', label: 'S · Surface' }, { value: 'R', label: 'R · Regional' }];
export const PICK_TYPES = [{ value: 'R', label: 'R · Regular' }, { value: 'P', label: 'P · Pickup' }];
export const RISKS = [{ value: 'NONE', label: 'NONE' }, { value: 'OWNER', label: "OWNER's risk" }, { value: 'CARRIER', label: "CARRIER's risk" }];
export const PAPERS = [
  { value: 'NONE', label: 'NONE' }, { value: 'INVOICE', label: 'INVOICE' }, { value: 'EWAY', label: 'E-WAY BILL' }, { value: 'CHALLAN', label: 'DELIVERY CHALLAN' },
];
export const COLL_MODES = [{ value: 'CASH', label: 'CASH' }, { value: 'DD', label: 'DD' }, { value: 'CHEQUE', label: 'CHEQUE' }];
export const PAY_MODES = [{ value: 'CASH', label: 'CASH' }, { value: 'UPI', label: 'UPI' }, { value: 'CASH+UPI', label: 'CASH + UPI' }];

const party = { code: '', name: '', address: '', city: '', state: '', pinCode: '', phone: '', gstin: '' };
const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const num = (v) => Number(v) || 0;

/** A fresh booking. docType 'NONDOC' (parcels) / 'DOC' (documents). */
export function blankBooking(user, docType) {
  return {
    docketNo: '', vas: 'NORMAL', saleType: 'CASH', clientText: '', onAccountOf: '', bookingMode: 'EX', custRefNo: '',
    source: 'D', pickupBy: undefined, routeType: undefined, vehicleNo: '', newVehicleNo: '', pickType: undefined, expectedDate: null,
    consigner: { ...party }, consignee: { ...party }, senderEmail: '', receiverEmail: '',
    pinCode: '', dest: {}, deliveryMode: 'DM-101', packets: 1,
    actualWeight: 0, dimL: null, dimB: null, dimH: null, transporterId: '', risk: 'NONE', policyNo: '', codAmount: 0, collMode: undefined,
    ddChqFavor: '', paperType: 'NONE', itemDescription: '', freightAmt: null, payMode: 'CASH', cashAmount: 0, upiAmount: 0, transNo: '',
    itemContent: undefined, boxNo: '', remarks: '',
    // docket fields the screen fills itself
    bookingDate: dayjs(), customerType: 'General Client', bookingType: 'Paid', docType, loadType: 'PTL', rateOn: 'WEIGHT',
    taxMode: 'NA', gstPaidBy: 'Transporter', fuelPercent: 0, discountPercent: 0, chargeWeight: 0, charges: {}, originCity: user?.cityCode ?? '',
    volDivisor: 5000,
  };
}

/** A piece's volumetric weight: L × B × H (cm) / divisor; its charge weight the greater of that and its own weight. */
export function pieceWeights(p, divisor) {
  const vol = p.length && p.breadth && p.height ? round2((num(p.length) * num(p.breadth) * num(p.height)) / (num(divisor) || 5000)) : 0;
  const useVol = p.volReq !== 'NO';
  return { volWeight: vol, chargeWeight: round2(Math.max(num(p.actualWeight), useVol ? vol : 0)) };
}

/** the parcel's size (cm) when L, B and H are all given */
export const hasSize = (v) => num(v.dimL) > 0 && num(v.dimB) > 0 && num(v.dimH) > 0 && num(v.volDivisor) > 0;

/** The charge weight: L × B × H ÷ divide-by when the parcel's size is given (the whole parcel), else the actual weight. */
export const chargeWeightOf = (v) => round2(hasSize(v) ? (num(v.dimL) * num(v.dimB) * num(v.dimH)) / num(v.volDivisor) : v.actualWeight);

/** The booking's packets / weights from its pieces (none listed: the boxes typed on the screen). */
export function weightsOf(v, pieces) {
  if (!pieces.length) {
    return { packets: Math.max(1, Math.trunc(num(v.packets)) || 1), actualWeight: round2(v.actualWeight), chargeWeight: chargeWeightOf(v) };
  }
  return {
    packets: pieces.length,
    actualWeight: round2(pieces.reduce((a, p) => a + num(p.actualWeight), 0)),
    chargeWeight: round2(pieces.reduce((a, p) => a + num(p.chargeWeight), 0)),
  };
}

// ------------------------------------------------------------------ invoices
/** Goods worth more than this need an e-way bill (GST rule); up to it the invoice number is enough. */
export const EWAY_LIMIT = 50000;
export const EWAY = /^\d{12}$/;
export const invoiceTotal = (list) => round2(list.reduce((a, i) => a + num(i.invoiceValue), 0));

/** What the Paper box says for these invoices. */
export const paperFor = (list) => (list.some((i) => i.eWayBill) ? 'EWAY' : list.length ? 'INVOICE' : 'NONE');

/**
 * Rows copied from Excel (or typed with tabs / commas): invoice no, value, e-way no, date — the last two optional,
 * the date as DD/MM/YYYY or YYYY-MM-DD. Lines without an invoice no. are skipped.
 */
export function parseInvoicePaste(text, defaultDate) {
  const date = (s) => {
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s ?? '');
    const d = dmy ? dayjs(`${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`) : /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') ? dayjs(s) : null;
    return d?.isValid() ? d : null;
  };
  // Excel gives tabs; typed rows may use ; or ", " or spaces (a comma inside a number like 1,200 stays)
  const cells = (line) => (line.includes('\t') ? line.split('\t') : line.trim().split(/;|,\s+|\s+/)).map((c) => c.trim());
  return String(text).split(/\r?\n/).map(cells).filter((c) => c[0]).map(([no, value, eway, day]) => ({
    invoiceNo: no.toUpperCase(), invoiceValue: num(String(value ?? '').replace(/[₹,\s]/g, '')), eWayBill: EWAY.test(eway ?? '') ? eway : '',
    invoiceDate: date(day) || defaultDate,
  }));
}

/** the Other charges popup's charge-code rows that have a charge and an amount */
const extras = (rows) => (rows ?? []).filter((x) => x?.code && num(x.amount) > 0)
  .map((x) => ({ code: x.code, name: x.name || x.code, days: 0, amount: round2(x.amount) }));

/** Form values + pieces + invoices (all entered in the invoice popup) → POST / PUT /api/dockets body. */
export function toBody(v, pieces, invoiceList = []) {
  const w = weightsOf(v, pieces);
  const typedFreight = v.freightAmt !== null && v.freightAmt !== undefined && v.freightAmt !== '';
  const fmt = (d) => (d ? dayjs(d).format('YYYY-MM-DD') : '');
  const invoice = invoiceList.map((i) => ({
    invoiceNo: i.invoiceNo, invoiceDate: fmt(i.invoiceDate) || fmt(v.bookingDate), invoiceValue: num(i.invoiceValue),
    eWayBill: i.eWayBill || '', eWayBillDate: i.eWayBill ? fmt(i.eWayBillDate) || fmt(i.invoiceDate) || fmt(v.bookingDate) : '',
  }));
  return JSON.parse(JSON.stringify({
    docketNo: String(v.docketNo || '').trim().toUpperCase(),
    manualDocketNo: v.custRefNo || '',
    bookingDate: dayjs(v.bookingDate).format('YYYY-MM-DD'),
    expectedDate: v.expectedDate ? dayjs(v.expectedDate).format('YYYY-MM-DD') : '',
    bookingMode: v.bookingMode,
    customerType: v.onAccountOf ? 'Contractual Client' : 'General Client',
    docType: v.docType,
    loadType: 'PTL',
    bookingType: v.saleType === 'FOC' ? 'FOC' : v.vas.startsWith('TOPAY') ? 'To Pay' : 'Paid',
    deliveryMode: v.deliveryMode,
    originCity: v.originCity,
    originLocation: v.originLocation,
    destination: v.destination,
    destinationBranch: v.destinationBranch,
    destinationLocation: v.destinationLocation,
    pinCode: v.pinCode,
    odaLocation: v.odaLocation,
    onAccountOf: v.onAccountOf || '',
    billingAt: v.billingAt || '',
    consigner: { ...party, ...v.consigner },
    consignee: { ...party, ...v.consignee, pinCode: v.pinCode || v.consignee?.pinCode || '' },
    itemContent: v.itemContent,
    itemDescription: v.itemDescription,
    remarks: v.remarks,
    eWayBill: invoice.find((i) => i.eWayBill)?.eWayBill ?? '',
    gstPaidBy: v.gstPaidBy,
    rateOn: typedFreight ? 'FREIGHT' : v.rateOn,
    manualFreight: typedFreight ? num(v.freightAmt) : 0,
    rate: v.rate, rateId: v.rateId, minWeight: v.minWeight, minFreight: v.minFreight, fuelPercent: v.fuelPercent, discountPercent: v.discountPercent,
    docketCharge: v.docketCharge, charges: v.charges, freightType: v.freightType,
    additionalCharges: extras(v.additionalCharges), additionalChargesTax: extras(v.additionalChargesTax),
    packets: w.packets, actualWeight: w.actualWeight, chargeWeight: w.chargeWeight,
    taxMode: v.taxMode, igstRate: v.igstRate, cgstRate: v.cgstRate, sgstRate: v.sgstRate,
    invoices: invoice,
    insurance: (v.risk && v.risk !== 'NONE') || v.policyNo
      ? [{ riskAt: v.risk === 'OWNER' ? 'OW' : v.risk === 'CARRIER' ? 'CA' : '', policyNo: v.policyNo || '' }] : [],
    // the pieces' sizes, or the whole parcel's L × B × H typed on the screen
    dimensions: pieces.length ? pieces.filter((p) => p.length && p.breadth && p.height).map((p) => ({
      packets: 1, length: num(p.length), width: num(p.breadth), height: num(p.height), totalCft: p.volWeight, perCft: 1,
      chargeWeight: p.chargeWeight, actualWeight: num(p.actualWeight), weightType: 'KG',
    })) : hasSize(v) ? [{
      packets: w.packets, length: num(v.dimL), width: num(v.dimB), height: num(v.dimH), totalCft: w.chargeWeight, perCft: 1,
      chargeWeight: w.chargeWeight, actualWeight: w.actualWeight, weightType: 'KG',
    }] : [],
    courier: {
      vas: v.vas, saleType: v.saleType, custRefNo: v.custRefNo, source: v.source, pickupBy: v.pickupBy, routeType: v.routeType,
      vehicleNo: v.vehicleNo, newVehicleNo: v.newVehicleNo, pickType: v.pickType, senderEmail: v.senderEmail, receiverEmail: v.receiverEmail,
      transporterId: v.transporterId, risk: v.risk, paperType: v.paperType, topayAmount: v.topayAmount, codAmount: v.vas.includes('COD') ? num(v.codAmount) : 0,
      collMode: v.collMode, ddChqFavor: v.ddChqFavor, payMode: v.saleType === 'CASH' ? v.payMode : '', cashAmount: num(v.cashAmount),
      upiAmount: num(v.upiAmount), transNo: v.transNo, pkgBox: v.itemContent, boxNo: v.boxNo, volDivisor: num(v.volDivisor) || 5000,
      pieces: pieces.map((p) => ({
        refNo: p.refNo, xbRef: p.xbRef, actualWeight: num(p.actualWeight), length: num(p.length), breadth: num(p.breadth), height: num(p.height),
        volWeight: p.volWeight, chargeWeight: p.chargeWeight,
      })),
    },
  }));
}

/** GET /api/dockets/:no → form values + pieces + invoices (opening a booked AWB to update it). */
export function fromDocket(doc, user) {
  const h = doc.header; const p = doc.pricing; const c = doc.courier ?? {};
  const ins = doc.insurance?.[0];
  const values = {
    ...blankBooking(user, h.docType || 'NONDOC'),
    docketNo: h.docketNo, custRefNo: c.custRefNo ?? h.manualDocketNo, bookingDate: h.bookingDate ? dayjs(h.bookingDate) : dayjs(),
    expectedDate: h.expectedDate ? dayjs(h.expectedDate) : null, bookingMode: h.bookingMode, customerType: h.customerType,
    bookingType: h.bookingType, deliveryMode: h.deliveryMode, originCity: h.originCity, originLocation: h.originLocation,
    destination: h.destination, destinationBranch: h.destinationBranch, destinationLocation: h.destinationLocation,
    pinCode: h.pinCode || h.consignee?.pinCode, odaLocation: h.odaLocation, onAccountOf: h.onAccountOf, billingAt: h.billingAt,
    clientText: h.onAccountOf ? h.onAccountOf.replace(':', ' (') + ')' : '',
    consigner: { ...party, ...h.consigner }, consignee: { ...party, ...h.consignee }, itemContent: h.itemContent,
    itemDescription: h.itemDescription, remarks: h.remarks, gstPaidBy: h.gstPaidBy,
    ...p, charges: { ...p.charges }, actualWeight: p.actualWeight, chargeWeight: p.chargeWeight, packets: p.packets,
    additionalCharges: doc.additionalCharges ?? [], additionalChargesTax: doc.additionalChargesTax ?? [],
    freightAmt: p.rateOn === 'FREIGHT' ? h.freight : null,
    risk: ins?.riskAt === 'OW' ? 'OWNER' : ins?.riskAt === 'CA' ? 'CARRIER' : 'NONE', policyNo: ins?.policyNo ?? '',
    vas: c.vas || (h.bookingType === 'To Pay' ? 'TOPAY' : 'NORMAL'), saleType: c.saleType || (h.onAccountOf ? 'CREDIT' : 'CASH'),
    source: c.source, pickupBy: c.pickupBy || undefined, routeType: c.routeType || undefined, vehicleNo: c.vehicleNo, newVehicleNo: c.newVehicleNo,
    pickType: c.pickType || undefined, senderEmail: c.senderEmail, receiverEmail: c.receiverEmail, transporterId: c.transporterId,
    paperType: c.paperType || 'NONE', codAmount: c.codAmount ?? 0, collMode: c.collMode || undefined, ddChqFavor: c.ddChqFavor,
    payMode: c.payMode || 'CASH', cashAmount: c.cashAmount ?? 0, upiAmount: c.upiAmount ?? 0, transNo: c.transNo, boxNo: c.boxNo,
    volDivisor: c.volDivisor || 5000,
  };
  // the parcel's L × B × H (one size row, no pieces)
  const size = !(c.pieces ?? []).length ? doc.dimensions?.[0] : null;
  if (size) Object.assign(values, { dimL: size.length || null, dimB: size.width || null, dimH: size.height || null });
  const pieces = (c.pieces ?? []).map((x, i) => ({ ...x, key: i + 1, volReq: x.volWeight > 0 ? 'YES' : 'NO' }));
  const invoices = (doc.invoices ?? []).map((x, i) => ({
    key: i + 1, invoiceNo: x.invoiceNo, invoiceDate: x.invoiceDate ? dayjs(x.invoiceDate) : null, invoiceValue: x.invoiceValue,
    eWayBill: x.eWayBill, eWayBillDate: x.eWayBillDate ? dayjs(x.eWayBillDate) : null,
  }));
  return { values, pieces, invoices };
}
