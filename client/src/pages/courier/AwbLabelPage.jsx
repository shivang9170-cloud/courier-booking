// Route /print/awb/:awbNo — the AWB label of a courier booking, one per piece ("1/3", "2/3" …), 4 × 6 inch (100 × 150 mm)
// for a thermal label printer; also fits A4 (two per page). Code 128 barcode of the AWB (scanners read it as text),
// product, origin → destination city / PIN, receiver, sender, weight, and COD / To-pay amount in large letters.
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api, errorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import Barcode128 from '../../components/Barcode128.jsx';

const money = (v) => (Number(v) || 0).toFixed(2);

export default function AwbLabelPage() {
  const { awbNo } = useParams();
  const { user } = useAuth();
  const { data: d, error, isLoading } = useQuery({
    queryKey: ['docket', awbNo],
    queryFn: () => api.get(`/dockets/${encodeURIComponent(awbNo)}`).then((r) => r.data),
  });
  if (isLoading) return <div style={{ padding: 40 }}>Loading label…</div>;
  if (error) return <div style={{ padding: 40, color: '#b00' }}>{errorMessage(error)}</div>;

  const h = d.header; const c = d.courier ?? {}; const p = d.pricing;
  const pieces = c.pieces?.length ? c.pieces : Array.from({ length: Math.max(1, p.packets || 1) }, () => ({}));
  const cod = c.vas?.includes('COD') ? c.codAmount : 0;
  const topay = h.bookingType === 'To Pay';
  return (
    <div className="awb-labels">
      <style>{`
        .awb-labels { background: #fff; color: #000; padding: 12px; font-family: Arial, sans-serif; min-height: 100vh; }
        .awb-labels .bar { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
        .awb-label { width: 100mm; height: 150mm; border: 2px solid #000; box-sizing: border-box; padding: 3mm; margin: 0 6mm 6mm 0;
          display: inline-flex; flex-direction: column; vertical-align: top; break-after: page; font-size: 11px; }
        .awb-label .row { display: flex; justify-content: space-between; align-items: center; gap: 2mm; }
        .awb-label .co { font-size: 15px; font-weight: 800; }
        .awb-label .prod { border: 2px solid #000; padding: 0 2mm; font-weight: 800; font-size: 14px; }
        .awb-label .bc { text-align: center; margin: 2mm 0 1mm; }
        .awb-label .awb { text-align: center; font-size: 18px; font-weight: 800; letter-spacing: 1px; }
        .awb-label .route { border-top: 2px solid #000; border-bottom: 2px solid #000; margin: 2mm 0; padding: 1mm 0; }
        .awb-label .route .pin { font-size: 26px; font-weight: 800; }
        .awb-label .blk { margin-bottom: 1.5mm; line-height: 1.3; }
        .awb-label .blk small { display: block; font-weight: 700; text-transform: uppercase; font-size: 9px; }
        .awb-label .to { font-size: 13px; font-weight: 700; }
        .awb-label .money { margin-top: auto; border: 2px solid #000; text-align: center; padding: 1mm; font-size: 18px; font-weight: 800; }
        .awb-label .foot { font-size: 9px; display: flex; justify-content: space-between; margin-top: 1mm; }
        @media print { .awb-labels .bar { display: none; } .awb-labels { padding: 0; } .awb-label { margin: 0; } @page { size: 100mm 150mm; margin: 0; } }
      `}</style>
      <div className="bar">
        <button type="button" onClick={() => window.print()}>Print</button>
        <span>AWB {h.docketNo} · {pieces.length} label(s)</span>
      </div>
      {pieces.map((pc, i) => (
        <div className="awb-label" key={i}>
          <div className="row">
            <span className="co">{user.divName || 'COURIER'}</span>
            <span className="prod">{h.docType === 'DOC' ? 'DOX' : 'NONDOX'} · {h.bookingMode}</span>
          </div>
          <div className="bc"><Barcode128 value={h.docketNo} height={60} /></div>
          <div className="awb">{h.docketNo}</div>
          <div className="route row">
            <div>
              <small>From</small><br /><b>{h.consigner?.city || h.originCity}</b>
            </div>
            <div style={{ textAlign: 'right' }}>
              <small>To · {h.consignee?.city || h.destination}</small><br /><span className="pin">{h.pinCode || h.consignee?.pinCode}</span>
            </div>
          </div>
          <div className="blk to">
            <small>Deliver to</small>
            {h.consignee?.name}<br />
            {h.consignee?.address}{h.consignee?.address ? ', ' : ''}{h.consignee?.city} {h.consignee?.pinCode}<br />
            Ph: {h.consignee?.phone}
          </div>
          <div className="blk">
            <small>From</small>
            {h.consigner?.name} · {h.consigner?.city} · {h.consigner?.phone}
          </div>
          <div className="row blk">
            <span>Piece <b>{i + 1}/{pieces.length}</b></span>
            <span>Wt <b>{pc.chargeWeight || pc.actualWeight || p.chargeWeight} kg</b></span>
            <span>Date <b>{dayjs(h.bookingDate).format('DD/MM/YY')}</b></span>
          </div>
          {(pc.refNo || c.custRefNo) && <div className="blk">Ref: <b>{pc.refNo || c.custRefNo}</b></div>}
          <div className="money">
            {cod > 0 ? `COD ₹ ${money(cod)}` : topay ? `TO PAY ₹ ${money(h.grandTotal)}` : 'PREPAID'}
          </div>
          <div className="foot"><span>{h.itemDescription}</span><span>{c.boxNo ? `Box ${c.boxNo}` : ''}</span></div>
        </div>
      ))}
    </div>
  );
}
