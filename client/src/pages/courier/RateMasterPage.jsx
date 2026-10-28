// Rate Master — courier rates from Excel, one screen with three options (API: server/src/modules/courier/rates.routes.js):
//   Rate Card   choose whose card it is (General / a client / the franchises or one franchise) and its basis (Zone, State,
//               City, Location or PIN for From / To), the COD / FOV / ODA charges; Download Template, Choose Excel (the
//               slab columns are read here and shown), Save — the server checks every row (service, content, the To / From
//               values against the masters, the slabs, duplicate lanes) and saves only a clean file; it replaces the
//               party's card. The lower list is the cards in force: open one, download it, switch it off.
//   PIN Zones   the client's PIN → zone list (Excel PIN | ZONE), added to / replacing the list; the zones a ZONE card uses.
//   Check Rate  what a booking would be charged (the same calculation the booking screen uses).
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { App, Button, Checkbox, Input, InputNumber, Segmented, Select } from 'antd';
import dayjs from 'dayjs';
import { api, errorMessage, get } from '../../api/client.js';
import { CourierHead, ExportBar, ScanTable } from './ScanParts.jsx';
import { Clock, F, auto, money, sel } from './ui.jsx';
import { downloadRateSheet, downloadZoneSheet, readRateSheet, readZoneSheet } from './rateSheet.js';
import './courier.css';

const post = (path, body) => api.post(path, body).then((r) => r.data);
const RATE_FOR = [{ value: 'GENERAL', label: 'General (walk-in)' }, { value: 'CLIENT', label: 'Client' }, { value: 'FRANCHISE', label: 'Franchise' }];
const BASIS = ['ZONE', 'STATE', 'CITY', 'LOCATION', 'PIN'].map((b) => ({ value: b, label: b }));
const CONTENT = [{ value: 'NONDOC', label: 'NONDOX (parcel)' }, { value: 'DOC', label: 'DOX (document)' }];
const clock = <Clock render={(now) => <><span><b>Date</b>{now.format('DD/MM/YYYY')}</span><span><b>Time</b>{now.format('HH:mm:ss')}</span></>} />;
const slabText = (l) => l.slabs.map((x) => `${x.upto}: ${x.rate}`).join(' · ');
const problemsOf = (err) => err?.response?.data?.details?.map((d) => d.message) ?? [];

export default function RateMasterPage() {
  const [mode, setMode] = useState('card');
  const opts = useQuery({ queryKey: ['courier-rate-options'], queryFn: () => get('/courier-rates/options'), retry: false });
  return (
    <div className="cb">
      <CourierHead title="Rate Master" sub={{ card: '(Rate card from Excel)', zones: '(PIN → zone list)', check: '(What a booking is charged)' }[mode]} />
      <Segmented size="small" style={{ marginBottom: 6 }} value={mode} onChange={setMode}
        options={[{ value: 'card', label: 'Rate Card' }, { value: 'zones', label: 'PIN Zones' }, { value: 'check', label: 'Check Rate' }]} />
      {opts.error && <div className="cb-result bad">✗ {errorMessage(opts.error)}</div>}
      {mode === 'card' && <RateCard opts={opts.data} refresh={opts.refetch} />}
      {mode === 'zones' && <Zones opts={opts.data} refresh={opts.refetch} />}
      {mode === 'check' && <CheckRate opts={opts.data} />}
    </div>
  );
}

const blankCard = { rateFor: 'GENERAL', partyCode: '', basis: 'ZONE', codPct: 0, codMin: 0, fovPct: 0, fovMin: 0, odaAwb: 0, odaKg: 0 };

function RateCard({ opts, refresh }) {
  const { message, modal } = App.useApp();
  const fileRef = useRef(null);
  const [card, setCard] = useState(blankCard);
  const [file, setFile] = useState(null);       // { name, lanes, problems }
  const [serverProblems, setServerProblems] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setCard((c) => ({ ...c, ...patch }));
  const parties = card.rateFor === 'CLIENT' ? opts?.clients ?? [] : card.rateFor === 'FRANCHISE' ? opts?.franchises ?? [] : [];
  const lanes = file?.lanes ?? [];

  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setServerProblems([]);
    try {
      const r = await readRateSheet(f);
      setFile({ name: f.name, ...r });
      if (r.problems.length) message.error(`${r.problems.length} problem(s) in the file`);
      else message.success(`${r.lanes.length} lane(s) read from ${f.name} — check them, then Save`);
    } catch (err) { message.error(`Could not read ${f.name}: ${err.message}`); }
  }

  async function save() {
    if (card.rateFor === 'CLIENT' && !card.partyCode) { message.warning('Choose the client'); return; }
    if (!lanes.length || file?.problems.length) { message.warning('Choose a clean Excel first'); return; }
    const existing = (opts?.cards ?? []).find((c) => c.rateFor === card.rateFor && c.partyCode === (card.rateFor === 'GENERAL' ? '' : card.partyCode));
    if (existing && !(await modal.confirm({
      title: `Replace the card in force (${existing.lines} lanes, ${existing.basis}, uploaded ${dayjs(existing.uploadedAt).format('DD/MM/YYYY')})?`,
      content: `${lanes.length} lanes from ${file.name} take its place.`, okText: 'Replace', cancelText: 'Go back', autoFocusButton: 'cancel',
    }))) return;
    setBusy(true); setServerProblems([]);
    try {
      const partyName = parties.find((p) => p.value === card.partyCode)?.name ?? '';
      const r = await post('/courier-rates/cards', { ...card, partyName, fileName: file.name, lanes });
      message.success(r.message);
      setFile(null); refresh();
    } catch (err) {
      setServerProblems(problemsOf(err));
      message.error(errorMessage(err));
    } finally { setBusy(false); }
  }

  async function open(c) {
    try {
      const full = await get(`/courier-rates/cards/${c.id}`);
      setCard({ rateFor: full.rateFor, partyCode: full.partyCode, basis: full.basis, codPct: full.codPct, codMin: full.codMin, fovPct: full.fovPct,
        fovMin: full.fovMin, odaAwb: full.odaAwb, odaKg: full.odaKg });
      setFile({ name: `${full.fileName || 'card'} (in force)`, lanes: full.lanes.map((l, i) => ({ ...l, row: i + 2 })), problems: [], inForce: true });
      setServerProblems([]);
    } catch (err) { message.error(errorMessage(err)); }
  }
  async function download(c) {
    try {
      const full = await get(`/courier-rates/cards/${c.id}`);
      await downloadRateSheet({ basis: full.basis, lanes: full.lanes, name: `rate-card-${full.rateFor.toLowerCase()}${full.partyCode ? `-${full.partyCode}` : ''}` });
    } catch (err) { message.error(errorMessage(err)); }
  }
  async function switchOff(c) {
    if (!(await modal.confirm({ title: `Switch off the ${c.rateFor} ${c.partyName || c.partyCode} card?`, content: 'Its bookings then take the General card.', okText: 'Switch off', autoFocusButton: 'cancel' }))) return;
    try { const r = await post(`/courier-rates/cards/${c.id}/off`, {}); message.success(r.message); refresh(); } catch (err) { message.error(errorMessage(err)); }
  }

  const LANES = [
    { title: 'Row', dataIndex: 'row', width: 50 },
    { title: 'Service', dataIndex: 'service' },
    { title: 'Content', dataIndex: 'content' },
    { title: 'From', dataIndex: 'from' },
    { title: 'To', dataIndex: 'to' },
    { title: 'Slabs (upto kg: ₹)', dataIndex: 'slabs', render: (_, l) => slabText(l), value: slabText },
    { title: 'ADD', dataIndex: 'addRate', render: (_, l) => (l.addRate !== null && l.addRate !== '' && l.addRate !== undefined ? `${l.addPer} kg: ${l.addRate}` : '') },
    { title: 'MIN', dataIndex: 'minCharge' },
  ];
  const CARDS = [
    { title: 'Rate for', dataIndex: 'rateFor' },
    { title: 'Party', dataIndex: 'partyName', render: (v, c) => v || c.partyCode || (c.rateFor === 'FRANCHISE' ? 'all franchises' : '—') },
    { title: 'Basis', dataIndex: 'basis' },
    { title: 'Lanes', dataIndex: 'lines', align: 'right' },
    { title: 'COD', dataIndex: 'codPct', render: (_, c) => (c.codPct || c.codMin ? `${c.codPct}% min ₹${c.codMin}` : '') },
    { title: 'FOV', dataIndex: 'fovPct', render: (_, c) => (c.fovPct || c.fovMin ? `${c.fovPct}% min ₹${c.fovMin}` : '') },
    { title: 'ODA', dataIndex: 'odaAwb', render: (_, c) => (c.odaAwb || c.odaKg ? `₹${c.odaAwb}/AWB · ₹${c.odaKg}/kg` : '') },
    { title: 'File', dataIndex: 'fileName' },
    { title: 'By', dataIndex: 'uploadedBy' },
    { title: 'Uploaded', dataIndex: 'uploadedAt', render: (t) => (t ? dayjs(t).format('DD/MM/YY HH:mm') : '') },
    { title: '', width: 190, render: (_, c) => (
      <span>
        <Button size="small" type="link" onClick={() => open(c)}>Open</Button>
        <Button size="small" type="link" onClick={() => download(c)}>Download</Button>
        <Button size="small" type="link" danger onClick={() => switchOff(c)}>Off</Button>
      </span>
    ) },
  ];
  const allProblems = [...(file?.problems ?? []), ...serverProblems];
  return (
    <>
      <div className="cb-box"><div className="cb-grid">
        <F label="Rate For" span={3} req><Select {...sel(RATE_FOR)} value={card.rateFor} onChange={(v) => set({ rateFor: v, partyCode: '' })} style={{ width: '100%' }} /></F>
        <F label={card.rateFor === 'FRANCHISE' ? 'Franchise (blank = all)' : 'Client'} span={6} req={card.rateFor === 'CLIENT'} auto={card.rateFor === 'GENERAL'}>
          {card.rateFor === 'GENERAL' ? <Input {...auto} value="All walk-in / cash bookings" />
            : <Select {...sel(parties)} allowClear value={card.partyCode || undefined} onChange={(v) => set({ partyCode: v ?? '' })} style={{ width: '100%' }} />}
        </F>
        <F label="Rate by (From / To)" span={3} req><Select {...sel(BASIS)} value={card.basis} onChange={(v) => set({ basis: v })} style={{ width: '100%' }} /></F>
        <F label="COD %" span={2}><InputNumber size="small" min={0} max={100} controls={false} value={card.codPct} onChange={(v) => set({ codPct: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="COD min ₹" span={2}><InputNumber size="small" min={0} controls={false} value={card.codMin} onChange={(v) => set({ codMin: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="FOV %" span={2}><InputNumber size="small" min={0} max={100} controls={false} value={card.fovPct} onChange={(v) => set({ fovPct: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="FOV min ₹" span={2}><InputNumber size="small" min={0} controls={false} value={card.fovMin} onChange={(v) => set({ fovMin: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="ODA ₹/AWB" span={2}><InputNumber size="small" min={0} controls={false} value={card.odaAwb} onChange={(v) => set({ odaAwb: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="ODA ₹/kg" span={2}><InputNumber size="small" min={0} controls={false} value={card.odaKg} onChange={(v) => set({ odaKg: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="Excel" span={6} auto><Input {...auto} value={file?.name ?? ''} /></F>
        <F label="Lanes" span={2} auto><Input {...auto} value={lanes.length || ''} /></F>
      </div></div>
      <input ref={fileRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={pick} />
      <div className="cb-bar">
        <Button size="small" onClick={() => downloadRateSheet({ basis: card.basis, modes: opts?.modes, zones: opts?.zones })}>Download Template</Button>
        <Button size="small" onClick={() => fileRef.current?.click()}>Choose Excel…</Button>
        <Button size="small" className="cb-orange" onClick={save} loading={busy} disabled={!lanes.length || allProblems.length > 0 || file?.inForce}>Save Rate Card</Button>
        <Button size="small" className="cb-red" onClick={() => { setFile(null); setServerProblems([]); setCard(blankCard); }}>Cancel</Button>
        {clock}
        <span style={{ marginLeft: 'auto' }}>{file?.inForce ? 'Card in force — choose an Excel to replace it' : ''}</span>
      </div>
      {allProblems.length > 0 && (
        <div className="cb-result bad" style={{ maxHeight: 120, overflow: 'auto' }}>
          ✗ {allProblems.length} problem(s) — nothing saved:<br />{allProblems.slice(0, 100).map((p) => <div key={p}>· {p}</div>)}
        </div>
      )}
      <ScanTable columns={LANES} rows={lanes} rowKey={(l) => `${l.row}|${l.to}`} height={200} empty="Choose an Excel (or Open a card below) — its lanes show here" />
      <div style={{ margin: '6px 0 2px', fontWeight: 700 }}>Rate cards in force</div>
      <ScanTable columns={CARDS} rows={opts?.cards ?? []} rowKey="id" height={150} empty="No rate card yet — bookings take the old rates" />
      <ExportBar fileName="rate-cards" columns={CARDS} rows={opts?.cards ?? []} onRefresh={refresh} />
    </>
  );
}

function Zones({ opts, refresh }) {
  const { message, modal } = App.useApp();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);   // { name, rows, problems }
  const [replace, setReplace] = useState(false);
  const [serverProblems, setServerProblems] = useState([]);
  const [busy, setBusy] = useState(false);
  const zones = opts?.zones ?? [];
  const pins = zones.reduce((a, z) => a + z.pins, 0);

  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setServerProblems([]);
    try {
      const r = await readZoneSheet(f);
      setFile({ name: f.name, ...r });
      if (r.problems.length) message.error(r.problems[0]); else message.success(`${r.rows.length} PIN(s) read — check, then Save`);
    } catch (err) { message.error(`Could not read ${f.name}: ${err.message}`); }
  }
  async function save() {
    if (replace && !(await modal.confirm({ title: `Replace the whole list (${pins} PINs) with ${file.rows.length}?`, okText: 'Replace', autoFocusButton: 'cancel' }))) return;
    setBusy(true); setServerProblems([]);
    try {
      const r = await post('/courier-rates/zones', { rows: file.rows, replace });
      message.success(r.message); setFile(null); refresh();
    } catch (err) { setServerProblems(problemsOf(err)); message.error(errorMessage(err)); } finally { setBusy(false); }
  }
  async function downloadAll() {
    try { await downloadZoneSheet(await get('/courier-rates/zones')); } catch (err) { message.error(errorMessage(err)); }
  }
  const problems = [...(file?.problems ?? []), ...serverProblems];
  const ROWS = [{ title: 'Row', dataIndex: 'row', width: 60 }, { title: 'PIN', dataIndex: 'pin' }, { title: 'Zone', dataIndex: 'zone' }];
  const ZONES = [{ title: 'Zone', dataIndex: 'zone' }, { title: 'PINs', dataIndex: 'pins', align: 'right' }];
  return (
    <>
      <div className="cb-box"><div className="cb-grid">
        <F label="Zones" span={2} auto><Input {...auto} value={zones.length} /></F>
        <F label="PINs" span={2} auto><Input {...auto} value={pins} /></F>
        <F label="Excel" span={6} auto><Input {...auto} value={file?.name ?? ''} /></F>
        <F label="Rows" span={2} auto><Input {...auto} value={file?.rows.length ?? ''} /></F>
      </div></div>
      <input ref={fileRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={pick} />
      <div className="cb-bar">
        <Button size="small" onClick={() => downloadZoneSheet()}>Download Template</Button>
        <Button size="small" onClick={downloadAll} disabled={!pins}>Download Current</Button>
        <Button size="small" onClick={() => fileRef.current?.click()}>Choose Excel…</Button>
        <Checkbox checked={replace} onChange={(e) => setReplace(e.target.checked)}>Replace the whole list (else add / change)</Checkbox>
        <Button size="small" className="cb-orange" onClick={save} loading={busy} disabled={!file?.rows.length || problems.length > 0}>Save Zones</Button>
        {clock}
      </div>
      {problems.length > 0 && (
        <div className="cb-result bad" style={{ maxHeight: 120, overflow: 'auto' }}>✗ {problems.length} problem(s) — nothing saved:<br />{problems.slice(0, 100).map((p) => <div key={p}>· {p}</div>)}</div>
      )}
      <ScanTable columns={ROWS} rows={(file?.rows ?? []).slice(0, 500)} rowKey="row" height={200} empty="Choose an Excel with PIN and ZONE columns" />
      <div style={{ margin: '6px 0 2px', fontWeight: 700 }}>Zones in the list</div>
      <ScanTable columns={ZONES} rows={zones} rowKey="zone" height={160} empty="No PIN zones yet" />
    </>
  );
}

function CheckRate({ opts }) {
  const { message } = App.useApp();
  const [q, setQ] = useState({ clientCode: '', service: 'EX', content: 'NONDOC', pin: '', weight: 1, codAmount: 0, invoiceValue: 0 });
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setQ((x) => ({ ...x, ...patch }));
  async function check() {
    if (!/^\d{6}$/.test(q.pin)) { message.warning('Enter the destination PIN'); return; }
    setBusy(true);
    try { setR(await get('/courier-rates/quote', q)); } catch (err) { message.error(errorMessage(err)); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="cb-box"><div className="cb-grid">
        <F label="Client (blank = walk-in)" span={6}><Select {...sel(opts?.clients ?? [])} allowClear value={q.clientCode || undefined} onChange={(v) => set({ clientCode: v ?? '' })} style={{ width: '100%' }} /></F>
        <F label="Service" span={3}><Select {...sel(opts?.modes ?? [])} value={q.service} onChange={(v) => set({ service: v })} style={{ width: '100%' }} /></F>
        <F label="Content" span={3}><Select {...sel(CONTENT)} value={q.content} onChange={(v) => set({ content: v })} style={{ width: '100%' }} /></F>
        <F label="To PIN" span={3} req><Input size="small" maxLength={6} value={q.pin} onChange={(e) => set({ pin: e.target.value.replace(/\D/g, '') })} onPressEnter={check} /></F>
        <F label="Charge Wt kg" span={2}><InputNumber size="small" min={0.01} controls={false} value={q.weight} onChange={(v) => set({ weight: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="COD ₹" span={2}><InputNumber size="small" min={0} controls={false} value={q.codAmount} onChange={(v) => set({ codAmount: v ?? 0 })} style={{ width: '100%' }} /></F>
        <F label="Invoice ₹" span={3}><InputNumber size="small" min={0} controls={false} value={q.invoiceValue} onChange={(v) => set({ invoiceValue: v ?? 0 })} style={{ width: '100%' }} /></F>
      </div></div>
      <div className="cb-bar">
        <Button size="small" className="cb-orange" onClick={check} loading={busy}>Check</Button>
        {clock}
      </div>
      {r && (
        <div className={`cb-result ${r.found ? 'ok' : 'bad'}`}>
          {r.found ? '✓ ' : '✗ '}{r.note}
          {r.found && <div style={{ marginTop: 4 }}>Freight <b>₹{money(r.freight)}</b>{r.cod ? <> · COD <b>₹{money(r.cod)}</b></> : null}{r.fov ? <> · FOV <b>₹{money(r.fov)}</b></> : null}{r.oda ? <> · ODA <b>₹{money(r.oda)}</b></> : null} · before GST</div>}
        </div>
      )}
    </>
  );
}
