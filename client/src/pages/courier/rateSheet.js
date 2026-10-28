// Rate Master — the Excel side (exceljs, loaded only when needed):
//   readRateSheet   the lanes of a rate card in slab columns: Service | Content | From | To | 0.25 | 0.5 | 1 … | ADD 0.5 | MIN
//                   (headings found by name, any order; a number heading = "upto that kg" — "250 GM" = 0.25; "ADD x" =
//                   each further x kg; "-" or blank = no rate in that slab)
//   readZoneSheet   PIN | ZONE rows
//   template / download of a card and of the zone list, in the same layout (what is downloaded can be uploaded back)
const loadExcel = () => import('exceljs').then((m) => m.default ?? m);

function saveBlob(buffer, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** a cell's value as text (numbers, formulas, rich text, hyperlinks) */
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
}
const head = (v) => cellText(v).toUpperCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim();
const weightOf = (h) => {   // "0.5", "UPTO 1", "1 KG", "250 GM" → kg
  const m = /^(?:UPTO|UP TO|<=)?\s*([\d.]+)\s*(KG|KGS|GM|GMS|G)?$/.exec(h);
  if (!m) return null;
  const x = Number(m[1]);
  if (!Number.isFinite(x) || x <= 0) return null;
  return /^G/.test(m[2] ?? '') ? x / 1000 : x;
};

async function firstSheet(file) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet('RATES') ?? wb.getWorksheet('ZONES') ?? wb.worksheets[0];
  if (!ws) throw new Error('The file has no sheet');
  return ws;
}

/** → { lanes, columns: { slabs: [kg…], addPer }, problems } */
export async function readRateSheet(file) {
  const ws = await firstSheet(file);
  const col = { slabs: [] };
  ws.getRow(1).eachCell({ includeEmpty: false }, (c, i) => {
    const h = head(c.value);
    if (['SERVICE', 'MODE', 'PRODUCT'].includes(h)) col.service = i;
    else if (['CONTENT', 'TYPE', 'DOX/NONDOX'].includes(h)) col.content = i;
    else if (h.startsWith('FROM')) col.from = i;
    else if (h.startsWith('TO')) col.to = i;
    else if (/^MIN/.test(h)) col.min = i;
    else if (/^(ADD|ADDL|ADDITIONAL)\b/.test(h)) { col.add = i; col.addPer = weightOf(h.replace(/^(ADDITIONAL|ADDL|ADD)\.?\s*/, '')); }
    else { const w = weightOf(h); if (w) col.slabs.push({ i, upto: w }); }
  });
  const problems = [];
  if (!col.to) problems.push('No "To" column (the destination zone / state / city / location / PIN) in row 1');
  if (!col.slabs.length) problems.push('No slab columns in row 1 (e.g. 0.5, 1, 2 — the "upto" weights)');
  if (col.add && !col.addPer) problems.push('The ADD column needs its weight in the heading, e.g. "ADD 0.5"');
  if (problems.length) return { lanes: [], columns: col, problems };
  const lanes = [];
  const rateOf = (v) => { const t = cellText(v).replace(/[₹,\s]/g, ''); return t === '' || t === '-' ? null : t; };
  ws.eachRow({ includeEmpty: false }, (r, row) => {
    if (row === 1) return;
    const to = cellText(r.getCell(col.to).value);
    const slabs = col.slabs.map((x) => ({ upto: x.upto, rate: rateOf(r.getCell(x.i).value) })).filter((x) => x.rate !== null);
    if (!to && !slabs.length) return;   // an empty row
    const bad = slabs.find((x) => !Number.isFinite(Number(x.rate)));
    if (bad) problems.push(`Row ${row}: "${bad.rate}" in the ${bad.upto} kg column is not a number`);
    lanes.push({
      row, service: col.service ? cellText(r.getCell(col.service).value) || 'ALL' : 'ALL', content: col.content ? cellText(r.getCell(col.content).value) || 'ALL' : 'ALL',
      from: col.from ? cellText(r.getCell(col.from).value) : '', to,
      slabs: slabs.map((x) => ({ upto: x.upto, rate: Number(x.rate) })),
      addPer: col.add ? col.addPer : null, addRate: col.add ? rateOf(r.getCell(col.add).value) : null, minCharge: col.min ? rateOf(r.getCell(col.min).value) : null,
    });
  });
  if (!lanes.length) problems.push('No rate rows under the headings');
  return { lanes, columns: col, problems };
}

/** → { rows: [{ row, pin, zone }], problems } */
export async function readZoneSheet(file) {
  const ws = await firstSheet(file);
  const col = {};
  ws.getRow(1).eachCell({ includeEmpty: false }, (c, i) => {
    const h = head(c.value);
    if (['PIN', 'PINCODE', 'PIN CODE', 'PIN_CODE'].includes(h)) col.pin = i;
    else if (h.startsWith('ZONE')) col.zone = i;
  });
  if (!col.pin || !col.zone) return { rows: [], problems: ['Row 1 needs the headings PIN and ZONE'] };
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (r, row) => {
    if (row === 1) return;
    const pin = cellText(r.getCell(col.pin).value);
    const zone = cellText(r.getCell(col.zone).value);
    if (pin || zone) rows.push({ row, pin, zone });
  });
  return { rows, problems: rows.length ? [] : ['No PIN rows under the headings'] };
}

const SAMPLE_TO = { ZONE: ['LOCAL', 'METRO', 'ROI'], STATE: ['DELHI', 'MAHARASHTRA', 'WEST BENGAL'], CITY: ['DELHI', 'MUMBAI', 'KOLKATA'],
  LOCATION: ['OKHLA', 'ANDHERI', 'SALT LAKE'], PIN: ['110020', '400053', '700091'] };

function styleHead(ws) {
  ws.getRow(1).eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } };
    c.border = { bottom: { style: 'thin', color: { argb: 'FF999999' } } };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

/** a card in slab columns; lanes empty → the template with sample rows for the basis */
export async function downloadRateSheet({ basis, lanes = [], name, modes = [], zones = [] }) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('RATES');
  const slabs = lanes.length ? [...new Set(lanes.flatMap((l) => l.slabs.map((x) => x.upto)))].sort((a, b) => a - b) : [0.25, 0.5, 1, 2, 5];
  const addPer = lanes.find((l) => l.addPer)?.addPer ?? 0.5;
  ws.addRow(['Service', 'Content', `From ${basis}`, `To ${basis}`, ...slabs, `ADD ${addPer}`, 'MIN']);
  const rows = lanes.length ? lanes.map((l) => [
    l.service, l.content, l.from, l.to, ...slabs.map((u) => l.slabs.find((x) => x.upto === u)?.rate ?? '-'), l.addRate ?? '', l.minCharge ?? '',
  ]) : [
    ['EXPRESS', 'DOX', '', SAMPLE_TO[basis][0], 25, 30, '-', '-', '-', 15, ''],
    ['EXPRESS', 'NONDOX', '', SAMPLE_TO[basis][1], '-', 60, 90, 150, 300, 40, 60],
    ['ALL', 'NONDOX', '', SAMPLE_TO[basis][2], '-', 50, 70, 110, 240, 30, ''],
  ];
  rows.forEach((r) => ws.addRow(r));
  ws.columns.forEach((c, i) => { c.width = i < 4 ? 16 : 10; });
  styleHead(ws);
  const help = wb.addWorksheet('Help');
  [
    ['How to fill the RATES sheet'],
    ['Service', `A booking mode (${modes.map((m) => m.label).join(', ') || 'EXPRESS …'}) or ALL`],
    ['Content', 'DOX (document), NONDOX (parcel) or ALL'],
    [`From ${basis}`, 'Blank = from anywhere. Else the origin, same kind as To'],
    [`To ${basis}`, basis === 'ZONE' ? `A zone of the PIN zone list (${zones.map((z) => z.zone).join(', ') || 'upload the zones first'})` : `The destination ${basis.toLowerCase()} (name or code)`],
    ['0.25, 0.5, 1 …', 'Slab headings = upto that many kg ("250 GM" works too); the cell = freight for that slab; "-" = no rate'],
    ['ADD 0.5', 'Above the last slab, each further 0.5 kg (or part) adds this; change the heading to your step, e.g. ADD 1'],
    ['MIN', 'Optional least freight'],
    ['', 'Columns can be added, removed or moved; only row 1 headings matter. Upload replaces the card.'],
  ].forEach((r) => help.addRow(r));
  help.getColumn(1).width = 18; help.getColumn(2).width = 100; help.getRow(1).font = { bold: true };
  saveBlob(await wb.xlsx.writeBuffer(), `${name || `rate-card-${basis.toLowerCase()}`}.xlsx`);
}

export async function downloadZoneSheet(rows = []) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('ZONES');
  ws.addRow(['PIN', 'ZONE']);
  (rows.length ? rows.map((r) => [r.pin, r.zone]) : [['110020', 'LOCAL'], ['400053', 'METRO'], ['700091', 'ROI']]).forEach((r) => ws.addRow(r));
  ws.getColumn(1).width = 12; ws.getColumn(2).width = 18;
  styleHead(ws);
  saveBlob(await wb.xlsx.writeBuffer(), rows.length ? 'pin-zones.xlsx' : 'pin-zones-template.xlsx');
}
