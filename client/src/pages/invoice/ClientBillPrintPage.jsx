// Client bill print — Summary format (like the pinnacle bill).
// Opens in its own tab without the menu; the browser's Print (or Save as PDF) prints it on A4.
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api, errorMessage } from '../../api/client.js';
import { amountInWords } from './amountInWords.js';
import { CompanyName, CompanyTitle } from '../../company/CompanyTitle.jsx';

const fmt = (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '');
const money = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const css = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #f5f5f5; }
  .bill { max-width: 1050px; margin: 16px auto; padding: 28px 32px; background: #fff; color: #111; font: 12px/1.5 Calibri, Arial, sans-serif; }
  .bill .toolbar { text-align: right; margin-bottom: 10px; }
  .bill .toolbar button { padding: 6px 18px; cursor: pointer; }
  .bill .cancelled { color: #c00; font-weight: bold; text-align: center; font-size: 16px; margin-bottom: 8px; }

  .bill .header { text-align: center; margin-bottom: 8px; }
  .bill .header h1 { font-size: 20px; margin: 0; text-transform: uppercase; letter-spacing: 1px; }
  .bill .header .address { font-size: 11px; color: #444; margin: 2px 0; }
  .bill .header h2 { font-size: 16px; margin: 10px 0 8px; letter-spacing: 1px; font-weight: bold; }

  .bill .info { display: flex; justify-content: space-between; margin-bottom: 10px; border: 1px solid #999; padding: 8px 10px; }
  .bill .info-left, .bill .info-right { font-size: 12px; }
  .bill .info-left { flex: 1; }
  .bill .info-right { text-align: right; min-width: 240px; }
  .bill .info-row { margin: 1px 0; }
  .bill .info-label { font-weight: bold; display: inline-block; min-width: 60px; }

  .bill table { width: 100%; border-collapse: collapse; margin-bottom: 0; }
  .bill th, .bill td { border: 1px solid #999; padding: 3px 6px; vertical-align: middle; font-size: 11px; }
  .bill th { background: #e8e8e8; font-weight: bold; text-align: center; white-space: nowrap; }
  .bill .r { text-align: right; }
  .bill .c { text-align: center; }
  .bill .page-total td { font-weight: bold; border-top: 2px solid #666; }
  .bill .grand-total td { font-weight: bold; border-top: 2px solid #333; font-size: 12px; }

  .bill .footer { margin-top: 16px; font-size: 11px; }
  .bill .footer .words { margin-bottom: 8px; }
  .bill .footer .bottom { display: flex; justify-content: space-between; margin-top: 24px; }
  .bill .footer .terms { max-width: 55%; }
  .bill .footer .terms h4 { margin: 0 0 4px; font-size: 11px; }
  .bill .footer .terms p { margin: 2px 0; color: #333; }
  .bill .footer .sign { text-align: right; }
  .bill .footer .sign .company { font-weight: bold; margin-bottom: 40px; }

  @media print {
    body { background: #fff; }
    .bill { margin: 0; padding: 0; max-width: none; }
    .bill .toolbar { display: none; }
    @page { size: A4 landscape; margin: 10mm; }
  }
`;

export default function ClientBillPrintPage() {
  const { billNo } = useParams();
  const { data: b, error, isLoading } = useQuery({
    queryKey: ['client-bill', billNo],
    queryFn: () => api.get(`/client-bills/${encodeURIComponent(billNo)}`).then((r) => r.data),
  });
  useEffect(() => { document.title = `Bill ${billNo}`; }, [billNo]);

  if (isLoading) return <div style={{ padding: 40 }}>Loading bill…</div>;
  if (error) return <div style={{ padding: 40, color: '#c00' }}>{errorMessage(error)}</div>;

  const other = (d) => d.otherCharge + d.fuel + d.afterTax;
  const docketCharge = (d) => d.docketCharge;
  const oda = () => 0;
  const totalOther = b.dockets.reduce((s, d) => s + other(d), 0);
  const totalCnChar = b.dockets.reduce((s, d) => s + docketCharge(d), 0);
  const totalOda = 0;
  const modeCode = (d) => {
    if (!d.modeCode) return '';
    const c = d.modeCode.charAt(0).toUpperCase();
    return c === 'R' || c === 'A' || c === 'S' ? c : d.modeCode.substring(0, 3);
  };

  return (
    <div className="bill">
      <style>{css}</style>
      <div className="toolbar"><button type="button" onClick={() => window.print()}>Print / Save as PDF</button></div>
      {b.status === 'Cancelled' && <div className="cancelled">CANCELLED</div>}

      <div className="header">
        <CompanyTitle as="h1" fallback={b.branch.name} />
        <div className="address">
          {[b.branch.address, b.branch.phone && `Tel No.${b.branch.phone}`].filter(Boolean).join(', ')}
        </div>
        <h2>Summary</h2>
      </div>

      <div className="info">
        <div className="info-left">
          <div className="info-row"><span className="info-label">Code</span> {b.client.code}</div>
          <div className="info-row"><span className="info-label">Name</span> <strong>{b.client.name}</strong></div>
          <div className="info-row"><span className="info-label">Address</span> {b.client.address}</div>
        </div>
        <div className="info-right">
          <div className="info-row"><span className="info-label">Period</span> {fmt(b.from)} <span style={{ margin: '0 4px' }}>To</span> {fmt(b.to)}</div>
          <div className="info-row"><span className="info-label">Ref No</span> {b.billNo}{b.manualBillNo ? ` (${b.manualBillNo})` : ''}</div>
          <div className="info-row"><span className="info-label">Date</span> {fmt(b.billDate)}</div>
          <div className="info-row">Page 1 of 1</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Sl No</th>
            <th>AWB NO.</th>
            <th>Ref NO.</th>
            <th>Date</th>
            <th>Origin</th>
            <th>Destination</th>
            <th>Mode</th>
            <th>Pcs</th>
            <th>Weight</th>
            <th>Othr Char</th>
            <th>Cn Char</th>
            <th>Oda</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {b.dockets.map((d, i) => (
            <tr key={d.docketNo}>
              <td className="c">{i + 1}</td>
              <td>{d.docketNo}</td>
              <td>{d.forwarder || d.docketNo}</td>
              <td className="c">{fmt(d.bookingDate)}</td>
              <td>{d.origin}</td>
              <td>{d.destination}</td>
              <td className="c">{modeCode(d)}</td>
              <td className="r">{d.packages}</td>
              <td className="r">{d.weight.toFixed(2)}</td>
              <td className="r">{money(other(d))}</td>
              <td className="r">{money(docketCharge(d))}</td>
              <td className="r">{money(oda())}</td>
              <td className="r">{money(d.total)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="grand-total">
            <td colSpan={9} className="r">Total</td>
            <td className="r">{money(totalOther)}</td>
            <td className="r">{money(totalCnChar)}</td>
            <td className="r">{money(totalOda)}</td>
            <td className="r">{money(b.totals.total)}</td>
          </tr>
          <tr className="grand-total">
            <td colSpan={12} className="r">Grand Total</td>
            <td className="r">{money(b.totals.total)}</td>
          </tr>
        </tfoot>
      </table>

      <div className="footer">
        <div className="words">
          <strong>In word :</strong>&nbsp;&nbsp;{amountInWords(b.totals.total)}
        </div>
        <div>E.&amp; O.E.</div>

        <div className="bottom">
          <div className="terms">
            <p><strong>Thanks For Your Business With Us</strong></p>
            <h4>TERMS &amp; CONDITIONS:</h4>
            <p>Payment should be made to authorised officer only against official receipt.</p>
            <p>Payment should be made within 7 days from the date of bill.</p>
            <p>Late payments are subject to an interest charge of 2% per bill.</p>
          </div>
          <div className="sign">
            <div className="company">For <CompanyName fallback={b.branch.name} /></div>
            <div>(Authorised Signatory)</div>
          </div>
        </div>
      </div>
    </div>
  );
}
