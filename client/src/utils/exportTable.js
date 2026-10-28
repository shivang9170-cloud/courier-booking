// Table export used by masters and reports. Replaces the Crystal Reports / GridView
// "Export to Excel" buttons with client-side CSV and PDF.
//
// columns: [{ title, dataIndex, align?, render?(value,row) -> string }]

function cellText(col, row) {
  const v = row[col.dataIndex];
  const out = col.exportValue ? col.exportValue(v, row) : v;
  return out === null || out === undefined ? '' : String(out);
}

export function exportCsv(filename, columns, rows) {
  const esc = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [
    columns.map((c) => esc(String(c.title))).join(','),
    ...rows.map((r) => columns.map((c) => esc(cellText(c, r))).join(',')),
  ];
  // BOM so Excel opens UTF-8 correctly
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  download(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export async function exportPdf(filename, title, columns, rows, { subtitle, landscape = true, totals } = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  doc.setFontSize(14);
  doc.text(title, 40, 40);
  if (subtitle) {
    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text(subtitle, 40, 56);
    doc.setTextColor(0);
  }
  autoTable(doc, {
    startY: subtitle ? 68 : 56,
    head: [columns.map((c) => c.title)],
    body: rows.map((r) => columns.map((c) => cellText(c, r))),
    foot: totals ? [columns.map((c) => (totals[c.dataIndex] ?? ''))] : undefined,
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [31, 95, 168] },
    footStyles: { fillColor: [230, 236, 245], textColor: 20, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(columns.map((c, i) => [i, { halign: c.align === 'right' ? 'right' : 'left' }])),
    didDrawPage: () => {
      const n = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.text(`Page ${n}  •  Printed ${new Date().toLocaleString('en-GB')}`, 40, doc.internal.pageSize.getHeight() - 20);
    },
  });
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * Real Excel file (.xlsx): a heading (title, sub-title lines), the header row, the rows with number / date formats, a
 * bold totals row; frozen header, column widths fitted. columns: [{ title, key, type: text | date | number | weight |
 * money | percent }]; totals: { key: number }.
 */
export async function exportXlsx(filename, title, columns, rows, { subtitles = [], totals } = {}) {
  const mod = await import('exceljs');
  const ExcelJS = mod.default ?? mod;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title.slice(0, 31).replace(/[\/?*[\]:]/g, ' '));
  const fmt = { money: '#,##0.00', weight: '#,##0.00', percent: '0.0"%"', number: '#,##0.##', date: 'dd/mm/yyyy' };
  ws.addRow([title]).font = { bold: true, size: 14 };
  for (const line of subtitles.filter(Boolean)) ws.addRow([line]).font = { color: { argb: 'FF555555' } };
  ws.addRow([]);
  const head = ws.addRow(columns.map((c) => c.title));
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5FA8' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  const headRow = head.number;
  for (const r of rows) {
    ws.addRow(columns.map((c) => {
      const v = r[c.key];
      if (v === null || v === undefined || v === '') return null;
      if (c.type === 'date') { const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); }
      if (['money', 'weight', 'percent', 'number'].includes(c.type)) return Number(v);
      return String(v);
    }));
  }
  if (totals) {
    const row = ws.addRow(columns.map((c, i) => (i === 0 ? 'Total' : totals[c.key] ?? null)));
    row.font = { bold: true };
    row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6ECF5' } }; });
  }
  columns.forEach((c, i) => {
    const column = ws.getColumn(i + 1);
    if (fmt[c.type]) column.numFmt = fmt[c.type];
    const longest = Math.max(String(c.title).length, ...rows.slice(0, 500).map((r) => String(r[c.key] ?? '').length));
    column.width = Math.min(45, Math.max(10, longest + 2));
  });
  ws.getRow(1).getCell(1).numFmt = '@';
  ws.views = [{ state: 'frozen', ySplit: headRow }];
  download(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
