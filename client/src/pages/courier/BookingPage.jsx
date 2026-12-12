// Booking (NONDOX / DOX) — the courier booking copy's only booking screen, for every login: AWB no., mode,
// On Client (whose customer this is: a client-master client only, its GSTIN filled in — the booking is on its account,
// CREDIT, its Rate Master card; blank = walk-in, cash), the sender and the receiver (as on the Docket Entry page: name,
// address, city, state, PIN, mobile), pieces, weight, the freight from the courier Rate Master and an Other Charges popup.
//   The sender may be left blank: Enter on its empty name goes straight to the receiver.
//   Weight: the actual weight, and the parcel's L × B × H ÷ divide-by (the whole parcel) as the charge weight — L left
//   blank: the actual weight is charged and Enter skips B, H and divide-by. Sale type CREDIT (with an On Client only):
//   the freight from the Rate Master, locked; CASH: typed.
//   Name boxes find saved consignor / consignee parties and temporary clients (every earlier new sender / receiver, kept
//   30 days after its last booking — server/src/modules/courier/booking.service.js); a mobile no. already known fills the rest.
//   City: from the city master, or "+ New city" there and then. The sender's city is the origin, the receiver's the
//   destination (its PIN, when given, picks the location / ODA and the PIN's rate zone).
//   The rest takes the courier booking's defaults (courierBooking.js blankBooking); it is saved as a docket with its
//   courier part. A booked AWB no. is refused here.
// Edit (mode="edit", COURIER → Booking → Edit) and Cancel (mode="cancel", COURIER → Booking → Cancel): the same screen for
// a booked AWB — its no. + Enter opens it. Edit: the admin may change it and Update; Cancel: the admin cancels it with a
// remark (not while it is on a manifest). Everyone else only reads it — the API lets only the admin change or cancel.
import { useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Col, Form, Input, InputNumber, Modal, Row, Segmented, Select, Space, Tag, Typography,
} from 'antd';
import { PrinterOutlined, SaveOutlined, StopOutlined } from '@ant-design/icons';
import { api, errorMessage, get } from '../../api/client.js';
import { arrowNav } from '../../utils/arrowNav.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import CitySelect from './CitySelect.jsx';
import { calculateDocket, OTHER_CHARGE_FIELDS } from '../../../../shared/docketCalc.js';
import { blankBooking, chargeWeightOf, fromDocket, toBody, weightsOf } from './courierBooking.js';

const upper = (v) => (typeof v === 'string' ? v.toUpperCase() : v);
const num = (v) => Number(v) || 0;
const money = (v) => num(v).toFixed(2);
const printLabel = (no) => window.open(`/print/awb/${encodeURIComponent(no)}`, '_blank');
const MOBILE = { pattern: /^\d{10}$/, message: 'Enter a 10-digit mobile number' };
const PARTY = ['code', 'name', 'address', 'city', 'cityCode', 'state', 'pinCode', 'phone', 'gstin'];
// CREDIT (On Client only): the freight from the Rate Master, not typed; CASH: the freight typed by hand
const SALE_TYPES = [{ value: 'CASH', label: 'Cash' }, { value: 'CREDIT', label: 'Credit' }];
const SIZE_BOXES = ['dimB', 'dimH', 'volDivisor'];   // after L: skipped while L is blank
const MASK = '•••';
/** "CLIENT NAME:CODE" → { name, code } */
const clientOf = (v) => { const s = String(v ?? ''); const i = s.lastIndexOf(':'); return i < 0 ? { name: s, code: '' } : { name: s.slice(0, i), code: s.slice(i + 1) }; };

/** a city name → its city-master code ('' when the master has no such city) */
async function cityCodeOf(name) {
  const n = String(name ?? '').trim().toUpperCase();
  if (!n) return '';
  const rows = await get('/courier/cities', { q: n }).catch(() => []);
  return rows.find((r) => r.name.toUpperCase() === n)?.value ?? '';
}

/** the name box's list: temporary clients, saved consignor / consignee parties (a client is the On Client box's) */
async function findParties(q) {
  const [temp, saved] = await Promise.all([
    get('/courier/temp-clients', { q }).catch(() => []),
    get('/dockets/lookup/consigners', { q }).catch(() => []),
  ]);
  const line = (r) => [r.name, r.phone, r.city].filter(Boolean).join(' · ');
  return [
    ...temp.map((t) => ({ kind: 'temp', ...t, value: t.name, label: <span><Tag color="gold">Temp</Tag>{line(t)}</span> })),
    ...saved.map((r) => ({ kind: 'party', ...r, value: r.name, label: <span><Tag>Party</Tag>{line(r)}</span> })),
  ];
}

/** On Client: a client of the client master only (searched by name or code) */
function ClientSelect({ value, onChange, label }) {
  const [q, setQ] = useState('');
  const { data: found = [], isFetching } = useQuery({
    queryKey: ['booking-clients', q], enabled: q.trim().length > 0, staleTime: 60_000, queryFn: () => get('/dockets/lookup/clients', { q: q.trim() }),
  });
  const options = useMemo(() => {
    const map = new Map(found.map((c) => [c.value, { value: c.value, label: `${c.name} (${c.code})` }]));
    if (value && !map.has(value)) { const c = clientOf(value); map.set(value, { value, label: label || `${c.name} (${c.code})` }); }
    return [...map.values()];
  }, [found, value, label]);
  return (
    <Select id="bk-client" showSearch allowClear filterOption={false} onSearch={setQ} loading={isFetching} value={value || undefined}
      onChange={(v) => onChange(v ?? '')} options={options} notFoundContent={q ? 'No client found' : null} />
  );
}

/** Sender / receiver: the Docket Entry page's consignor / consignee box (required: name and address must be filled) */
function PartyCard({ role, title, extra, form, onPick, onMobile, required, mobileRequired, pinRequired }) {
  const cityName = Form.useWatch([role, 'city'], form);
  return (
    <Card size="small" title={title} extra={extra} style={{ height: '100%' }} data-party={role}>
      <Form.Item label="Name" name={[role, 'name']} normalize={upper} rules={required ? [{ required: true, whitespace: true, message: 'Name is required' }] : []}>
        <SearchSelect id={`bk-${role}`} fetcher={findParties} onPick={(o) => onPick(role, o)} />
      </Form.Item>
      <Form.Item name={[role, 'code']} hidden><Input /></Form.Item>
      {/* the city's name (the docket keeps names; the box below shows it for the chosen code) */}
      <Form.Item name={[role, 'city']} hidden><Input /></Form.Item>
      <Form.Item label="Address" name={[role, 'address']} normalize={upper} rules={required ? [{ required: true, whitespace: true, message: 'Address is required' }] : []}>
        <Input.TextArea autoSize={{ minRows: 1, maxRows: 3 }} maxLength={500} />
      </Form.Item>
      <Row gutter={8}>
        <Col xs={24} md={12}>
          <Form.Item label="City" name={[role, 'cityCode']} rules={[{ required: true, message: 'City is required' }]}>
            <CitySelect label={cityName} />
          </Form.Item>
        </Col>
        <Col xs={12} md={6}><Form.Item label="State" name={[role, 'state']}><Input readOnly tabIndex={-1} /></Form.Item></Col>
        <Col xs={12} md={6}>
          <Form.Item label="PIN" name={[role, 'pinCode']} rules={[...(pinRequired ? [{ required: true, message: 'PIN is required' }] : []), { pattern: /^\d{6}$/, message: 'Enter a 6-digit PIN' }]}>
            <Input inputMode="numeric" maxLength={6} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Mobile" name={[role, 'phone']} rules={mobileRequired ? [{ required: true, message: 'Mobile is required' }, MOBILE] : [MOBILE]}>
            <Input inputMode="numeric" maxLength={10} onBlur={(e) => onMobile(role, e.target.value.trim())} />
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );
}

export default function BookingPage({ docType: initialType = 'NONDOC', mode = 'new' }) {
  const { user } = useAuth();
  const { message, modal } = App.useApp();
  const editMode = mode === 'edit';
  const cancelMode = mode === 'cancel';
  const openMode = editMode || cancelMode;                // a booked AWB is opened (not a new booking)
  const isAdmin = user.role === 'admin';
  const [form] = Form.useForm();
  const [docType, setDocType] = useState(initialType);
  const [saving, setSaving] = useState(false);
  const [rateNote, setRateNote] = useState('');
  const [loaded, setLoaded] = useState(null);             // an AWB opened for update
  const [last, setLast] = useState(null);                 // the AWB just booked (print again)
  const [cancelRemark, setCancelRemark] = useState('');
  const [chargesOpen, setChargesOpen] = useState(false);
  const rateTimer = useRef(null);
  const autoFreight = useRef(null);                       // the freight the Rate Master last put in (a typed one is kept)
  const awbChecked = useRef('');
  const picked = useRef({});                              // role → the name picked from the list (typed over: not that party)
  const stickyClient = useRef(() => { try { const s = sessionStorage.getItem('stickyClient'); return s ? JSON.parse(s) : null; } catch { return null; } });
  if (typeof stickyClient.current === 'function') stickyClient.current = stickyClient.current();
  const setStickyClient = (v) => { stickyClient.current = v; try { if (v) sessionStorage.setItem('stickyClient', JSON.stringify(v)); else sessionStorage.removeItem('stickyClient'); } catch {} };

  const { data: opts } = useQuery({ queryKey: ['docket-options'], queryFn: () => get('/dockets/options'), staleTime: 10 * 60_000 });
  const modes = opts?.bookingModes ?? [];

  const watched = Form.useWatch([], form);
  const onAccountOf = Form.useWatch('onAccountOf', form) || '';
  const clientText = Form.useWatch('clientText', form) || '';
  const saleType = Form.useWatch('saleType', form) || 'CASH';
  const chargeWeight = watched ? chargeWeightOf(form.getFieldsValue(true)) : 0;
  const dest = (watched && form.getFieldValue('dest')) || {};
  const totals = useMemo(() => {
    if (!watched) return null;
    const v = form.getFieldsValue(true);
    return v.vas ? calculateDocket({ ...toBody(v, []), divCode: user.divCode }) : null;
  }, [watched, form, user.divCode]);
  // the charge boxes and charge-code lines before tax (otherCharges) and after it
  const otherTotal = totals ? num(totals.otherCharges) + num(totals.additionalTaxTotal) : 0;
  // CREDIT: the Rate Master's rates are not shown on the booking screen (freight, charges and totals as •••)
  const hideRates = saleType === 'CREDIT';
  const freightAmt = Form.useWatch('freightAmt', form);
  const shown = (v) => (hideRates ? MASK : money(v));
  // Edit: nothing can be changed until an AWB is open, and then only by the admin (not a cancelled one); Cancel: read only
  const cancelled = Boolean(loaded?.header?.grnCancelled);
  const readOnly = openMode && (!loaded || !isAdmin || cancelMode || cancelled);

  // ------------------------------------------------------------------ a new booking
  async function start(type = docType) {
    const sc = stickyClient.current;
    form.resetFields();
    form.setFieldsValue({ ...blankBooking(user, type), source: 'D', additionalCharges: [], additionalChargesTax: [] });
    setRateNote(''); setLoaded(null); setCancelRemark(''); autoFreight.current = null; awbChecked.current = ''; picked.current = {};
    if (sc) {
      form.setFieldsValue({ onAccountOf: sc.onAccountOf, clientText: sc.clientText, clientGstin: sc.clientGstin, saleType: 'CREDIT', customerType: 'Contractual Client' });
    }
    const [num1, origin, city] = await Promise.all([
      openMode ? null : get('/dockets/lookup/next-number').catch(() => null),
      get('/dockets/lookup/origin-locations').catch(() => null),
      user.cityCode ? get('/dockets/lookup/city-state', { city: user.cityCode }).catch(() => null) : null,
    ]);
    if (num1?.docketNo) { form.setFieldValue('docketNo', num1.docketNo); awbChecked.current = num1.docketNo; }
    if (origin?.default) form.setFieldValue('originLocation', origin.default);
    // the sender is in the booking branch's city unless changed
    if (city?.city) form.setFieldValue('consigner', { ...form.getFieldValue('consigner'), city: city.city, cityCode: city.cityCode || user.cityCode, state: city.state });
    if (sc) fetchBillingAt().catch(() => {});
    setTimeout(() => document.getElementById('bk-awb')?.focus(), 50);
  }
  useEffect(() => { start(initialType); }, [initialType]); // eslint-disable-line react-hooks/exhaustive-deps

  // the options: freight type (the docket needs one) and the mode when none is set
  useEffect(() => {
    if (opts?.freightTypes?.length && !form.getFieldValue('freightType')) form.setFieldValue('freightType', opts.freightTypes[0].value);
    if (modes.length && !modes.some((m) => m.value === form.getFieldValue('bookingMode'))) form.setFieldValue('bookingMode', modes[0].value);
  }, [opts]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeType(type) {
    setDocType(type);
    form.setFieldValue('docType', type);
    scheduleRate();
  }

  // ------------------------------------------------------------------ an AWB already booked: open it to update
  async function openAwb(no) {
    try {
      const doc = await get(`/dockets/${encodeURIComponent(no)}`);
      const { values } = fromDocket(doc, user);
      const [fromCode, toCode] = await Promise.all([cityCodeOf(values.consigner?.city), cityCodeOf(values.consignee?.city)]);
      form.resetFields();
      form.setFieldsValue({
        ...values, clientText: '', clientGstin: '',
        consigner: { ...values.consigner, cityCode: fromCode }, consignee: { ...values.consignee, cityCode: toCode, pinCode: values.pinCode },
      });
      if (values.onAccountOf) loadClient(values.onAccountOf).catch(() => {});
      picked.current = { consigner: values.consigner?.code ? values.consigner.name : '', consignee: values.consignee?.code ? values.consignee.name : '' };
      setDocType(values.docType); setLoaded(doc); awbChecked.current = doc.header.docketNo;
      autoFreight.current = null;
      if (values.pinCode) get('/dockets/lookup/pin', { pin: values.pinCode }).then((r) => form.setFieldValue('dest', r)).catch(() => { });
      setCancelRemark('');
      message.info(`AWB ${doc.header.docketNo} opened${doc.header.grnCancelled ? ' (cancelled)' : isAdmin ? '' : ' (read only)'}`);
    } catch (e) { message.error(errorMessage(e)); }
  }

  /** the AWB no. entered: Edit / Cancel open it; a new booking refuses one already booked */
  async function onAwbEntered() {
    const no = String(form.getFieldValue('docketNo') || '').trim().toUpperCase();
    if (openMode) { if (no && no !== loaded?.header.docketNo) await openAwb(no); return; }
    if (!no || loaded || awbChecked.current === no) return;
    awbChecked.current = no;
    try {
      await get(`/dockets/${encodeURIComponent(no)}`);
      form.setFields([{ name: 'docketNo', errors: [`AWB ${no} is already booked (Edit opens it)`] }]);
    } catch { /* not booked yet: a new AWB */ }
  }

  // ------------------------------------------------------------------ sender / receiver
  /** a party from the list (or found by mobile) fills its box */
  async function fillParty(role, p, { keepCode = false } = {}) {
    const cityCode = p.cityCode || await cityCodeOf(p.city);
    const party = Object.fromEntries(PARTY.map((k) => [k, p[k] ?? '']));
    form.setFieldValue(role, { ...party, code: keepCode ? p.code ?? '' : '', cityCode });
    picked.current[role] = party.name;
    await applyCity(role, cityCode);
    if (role === 'consignee' && /^\d{6}$/.test(party.pinCode)) await onDestPin(party.pinCode);
  }

  async function onPick(role, o) {
    await fillParty(role, o, { keepCode: o.kind === 'party' });
  }

  /** a 10-digit mobile typed into an empty box: the temporary client with it fills the rest */
  async function onMobile(role, mobile) {
    if (!/^\d{10}$/.test(mobile) || String(form.getFieldValue([role, 'name']) ?? '').trim()) return;
    const t = await get(`/courier/temp-clients/by-mobile/${mobile}`).catch(() => null);
    if (t) await fillParty(role, t);
  }

  /** the On Client's master details: its name for the box and its GSTIN (the sender / receiver stay as typed) */
  async function loadClient(onAccountOf) {
    const d = await get('/dockets/lookup/client-defaults', { onAccountOf, destination: form.getFieldValue('destination') || '' });
    form.setFieldsValue({ clientText: `${d.client.name} (${d.client.code})`, clientGstin: d.party.gstin || '' });
    return d;
  }

  /** On Client picked: the booking is on its account (CREDIT, its rate card, billed on a client bill) */
  async function onClientPicked(onAccountOf) {
    try {
      const d = await loadClient(onAccountOf);
      form.setFieldsValue({ customerType: 'Contractual Client' });
      if (d.deliveryModes?.length === 1) form.setFieldValue('deliveryMode', d.deliveryModes[0]);
      await fetchBillingAt();
      applySaleType('CREDIT');
      setStickyClient({ onAccountOf, clientText: `${d.client.name} (${d.client.code})`, clientGstin: d.party.gstin || '' });
    } catch (e) {
      message.error(errorMessage(e));
      setWalkIn();
    }
  }

  /** no On Client: a walk-in booking, paid in cash */
  function setWalkIn() {
    form.setFieldsValue({ onAccountOf: '', clientText: '', clientGstin: '', customerType: 'General Client', billingAt: '' });
    applySaleType('CASH');
    setStickyClient(null);
  }

  /** CREDIT: the freight comes from the Rate Master (a typed one is dropped); CASH: typed by hand (the Rate Master's dropped) */
  function applySaleType(type) {
    const fromRates = form.getFieldValue('freightAmt') === autoFreight.current;
    form.setFieldValue('saleType', type);
    if (type === 'CREDIT' || fromRates) form.setFieldValue('freightAmt', null);
    autoFreight.current = null;
    setRateNote('');
    if (type === 'CREDIT') scheduleRate();
  }

  /** a city chosen for the sender (the origin) or the receiver (the destination) */
  async function applyCity(role, code) {
    if (!code) {
      if (role === 'consignee') form.setFieldsValue({ destination: undefined, destinationBranch: undefined });
      return;
    }
    try {
      const c = await get(`/courier/cities/${encodeURIComponent(code)}`);
      form.setFieldValue(role, { ...form.getFieldValue(role), city: c.name, cityCode: c.code, state: c.state });
      if (role === 'consigner') {
        form.setFieldValue('originCity', c.code);
      } else {
        form.setFieldsValue({ destination: c.name, destinationBranch: c.branch, destCityCode: c.code });
        // the PIN's location only while it is in this city
        const d0 = form.getFieldValue('dest') || {};
        if (d0.pin && d0.cityCode && d0.cityCode !== c.code) form.setFieldsValue({ dest: {}, destinationLocation: undefined, odaLocation: undefined });
      }
      await afterRoute();
    } catch (e) { message.error(errorMessage(e)); }
  }

  /** origin / destination known: GST, due date, billing branch, ODA, freight */
  async function afterRoute() {
    const v = form.getFieldsValue(true);
    if (!v.destination) return;
    const date = dayjs(v.bookingDate).format('YYYY-MM-DD');
    const [tax, exp] = await Promise.all([
      get('/dockets/lookup/tax', { destination: v.destination, bookingMode: v.bookingMode || 'EX', bookingDate: date }).catch(() => null),
      v.originCity && v.destCityCode ? get('/dockets/lookup/expected-date', { fromCity: v.originCity, toCity: v.destCityCode, bookingDate: date }).catch(() => null) : null,
    ]);
    if (tax) form.setFieldsValue({ taxMode: tax.taxMode, igstRate: tax.igstRate, cgstRate: tax.cgstRate, sgstRate: tax.sgstRate });
    if (exp?.expectedDate) form.setFieldValue('expectedDate', dayjs(exp.expectedDate));
    await fetchOda();
    await fetchBillingAt();
    fetchRate();
  }

  async function fetchBillingAt() {
    const v = form.getFieldsValue(true);
    if (!v.onAccountOf || !v.destination) return;
    try {
      const rows = await get('/dockets/lookup/billing-at', {
        onAccountOf: v.onAccountOf, destination: v.destination, bookingMode: v.bookingMode || 'EX',
        originLocation: v.originLocation ?? '', destinationLocation: v.destinationLocation ?? '',
      });
      if (rows.length) form.setFieldValue('billingAt', rows[0].code);
    } catch { /* billed at the booking branch */ }
  }

  /** the receiver's PIN (optional): its location (area, ODA) and rate zone; it gives the city when none is chosen */
  async function onDestPin(pin) {
    form.setFieldValue('pinCode', pin);
    if (!/^\d{6}$/.test(pin || '')) { form.setFieldsValue({ dest: {}, destinationLocation: undefined, odaLocation: undefined }); fetchOda(); scheduleRate(); return; }
    try {
      const r = await get('/dockets/lookup/pin', { pin });
      if (!r.serviceable) { form.setFieldsValue({ dest: { pin }, destinationLocation: undefined, odaLocation: undefined }); fetchOda(); scheduleRate(); return; }
      form.setFieldsValue({ dest: r, destinationLocation: r.locationCode, odaLocation: r.oda ? r.locationCode : undefined });
      if (!form.getFieldValue(['consignee', 'cityCode']) && r.cityCode) { await applyCity('consignee', r.cityCode); return; }
      await afterRoute();
    } catch (e) { message.error(errorMessage(e)); }
  }

  // ------------------------------------------------------------------ freight from the Rate Master
  function scheduleRate() {
    clearTimeout(rateTimer.current);
    rateTimer.current = setTimeout(fetchRate, 400);
  }

  async function fetchRate() {
    const v = form.getFieldsValue(true);
    if (v.saleType !== 'CREDIT') return;
    const weight = weightsOf(v, []).chargeWeight;
    if (!v.destination || !(weight > 0)) return;
    try {
      const q = await get('/courier/rates/quote', {
        clientCode: v.onAccountOf || '', service: v.bookingMode, content: v.docType, pin: v.dest?.serviceable ? v.dest.pin : '',
        city: v.destCityCode || v.destination, originLocation: v.originLocation ?? '', weight,
      });
      if (!q?.found) {
        form.setFieldValue('freightAmt', null); autoFreight.current = null;
        setRateNote('No Rate Master rate for this route');
        return;
      }
      form.setFieldValue('freightAmt', q.freight); autoFreight.current = q.freight;
      if (q.oda !== null) form.setFieldValue(['charges', 'oda'], q.oda);
      setRateNote('');   // the rate itself is not shown on the booking screen
    } catch (e) { setRateNote(errorMessage(e)); }
  }

  async function fetchOda() {
    const v = form.getFieldsValue(true);
    if (!v.odaLocation) { form.setFieldValue(['charges', 'oda'], 0); return; }
    const wt = weightsOf(v, []);
    try {
      const { charge } = await get('/dockets/lookup/oda', { location: v.odaLocation, weight: wt.chargeWeight });
      form.setFieldValue(['charges', 'oda'], charge ?? 0);
    } catch { /* ODA charge stays as it is */ }
  }

  function onValuesChange(changed) {
    if ('onAccountOf' in changed) { if (changed.onAccountOf) onClientPicked(changed.onAccountOf); else setWalkIn(); }
    for (const role of ['consigner', 'consignee']) {
      const c = changed[role];
      if (!c) continue;
      if ('cityCode' in c) applyCity(role, c.cityCode);
      if (role === 'consignee' && 'pinCode' in c) onDestPin(String(c.pinCode ?? '').trim());
      // a name typed over: not the party picked from the list any more
      if ('name' in c && picked.current[role] && c.name !== picked.current[role]) {
        picked.current[role] = '';
        form.setFieldValue([role, 'code'], '');
      }
    }
    if ('saleType' in changed) applySaleType(changed.saleType);
    const weight = ['actualWeight', 'dimL', 'dimB', 'dimH', 'volDivisor'].some((k) => k in changed);
    if (weight || ['packets', 'bookingMode'].some((k) => k in changed)) scheduleRate();
    if (weight && form.getFieldValue('odaLocation')) fetchOda();
  }

  // ------------------------------------------------------------------ save
  async function save() {
    if (saving) return;
    try { await form.validateFields(); } catch { message.error('Please fill in the required fields'); return; }
    const v = form.getFieldsValue(true);
    v.pinCode = v.consignee?.pinCode || '';
    const body = toBody(v, []);
    if (!body.destination || !body.destinationBranch) { message.error('Select the receiver city'); return; }
    if (!(body.actualWeight > 0)) { message.error('Enter the weight'); return; }
    const credit = v.saleType === 'CREDIT';
    if (credit && !v.onAccountOf) { message.error('Select the On Client for a credit booking'); return; }
    if (credit && !(num(v.freightAmt) > 0)) { message.error('No Rate Master rate for this route'); return; }
    if (!credit && (v.freightAmt === null || v.freightAmt === undefined || v.freightAmt === '')) { message.error('Enter the freight'); return; }
    const total = totals?.grandTotal ?? 0;
    // cash is paid at the counter; credit is billed later to the On Client (client bill)
    body.courier = { ...body.courier, payMode: credit ? '' : 'CASH', cashAmount: credit ? 0 : total, upiAmount: 0 };
    setSaving(true);
    try {
      const { data } = loaded
        ? await api.put(`/dockets/${encodeURIComponent(loaded.header.docketNo)}`, body)
        : await api.post('/dockets', body);
      // a credit booking's amount stays hidden here too
      message.success(`AWB ${data.docketNo} ${loaded ? 'updated' : 'booked'}${credit ? '' : ` · Total ₹${money(data.totals?.grandTotal)}`}`);
      if (editMode) { openAwb(data.docketNo); return; }
      setLast(data.docketNo);
      printLabel(data.docketNo);
      start();
    } catch (e) {
      const details = e.response?.data?.details;
      if (Array.isArray(details)) {
        form.setFields(details.map((d) => ({ name: d.path.replace(/^courier\./, '').split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)), errors: [d.message] })));
      }
      message.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  /** Cancel screen: the admin cancels the open AWB with a remark */
  function cancelAwb() {
    const no = loaded?.header.docketNo;
    if (!no) return;
    if (cancelRemark.trim().length < 3) { message.error('Enter the reason for cancelling'); document.getElementById('bk-cancel-remark')?.focus(); return; }
    modal.confirm({
      title: `Cancel AWB ${no}?`, content: 'A cancelled AWB cannot be booked again.', okText: 'Cancel AWB', okButtonProps: { danger: true },
      cancelText: 'Back', autoFocusButton: 'cancel',
      onOk: async () => {
        try {
          const { data } = await api.post(`/dockets/${encodeURIComponent(no)}/cancel`, { remark: cancelRemark.trim() });
          message.success(`AWB ${data.docketNo} cancelled`);
          start();
        } catch (e) { message.error(errorMessage(e)); }
      },
    });
  }

  /**
   * Enter moves to the next box (Shift+Enter: a new line in the address; an open list keeps its Enter). While the
   * sender's name is blank the rest of the sender is skipped: Enter on its empty name goes on to the receiver. While L is
   * blank, B, H and divide-by are skipped.
   */
  function enterToNext(e) {
    if (e.key !== 'Enter' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || chargesOpen) return;
    const t = e.target;
    if (!(t instanceof HTMLElement) || t.tagName === 'BUTTON' || t.getAttribute('aria-expanded') === 'true') return;
    const boxes = [...e.currentTarget.querySelectorAll('input, textarea')]
      .filter((el) => !el.disabled && el.type !== 'hidden' && el.offsetParent !== null && (!el.readOnly || el.closest('.ant-select')));
    const i = boxes.indexOf(t);
    if (i < 0) return;
    e.preventDefault();
    if (t.id === 'bk-awb') { onAwbEntered(); if (openMode) return; }
    const noSender = !String(form.getFieldValue(['consigner', 'name']) ?? '').trim();
    const noSize = !(num(form.getFieldValue('dimL')) > 0);
    const open = (el) => (!noSender || el.id === 'bk-consigner' || !el.closest('[data-party="consigner"]')) && !(noSize && SIZE_BOXES.includes(el.id));
    const next = boxes.slice(i + 1).find(open);
    if (!next) { if (!readOnly) save(); return; }
    next.focus();
    if (!next.closest('.ant-select') && typeof next.select === 'function') next.select();
  }

  return (
    <Card className="page-card" onKeyDownCapture={arrowNav}
      title={openMode
        ? (
          <Space>
            {`${editMode ? 'Booking Edit' : 'Booking Cancel'}${loaded ? ` · AWB ${loaded.header.docketNo}` : ''}`}
            {cancelled && <Tag color="red">Cancelled</Tag>}
            {!isAdmin && <Tag>Read only</Tag>}
          </Space>
        )
        : 'Booking'}
      extra={<Segmented value={docType} onChange={changeType} disabled={readOnly} options={[{ value: 'NONDOC', label: 'NONDOX' }, { value: 'DOC', label: 'DOX' }]} />}>
      <Form form={form} layout="vertical" disabled={readOnly} onValuesChange={onValuesChange} onFinish={save} onKeyDown={enterToNext}>
        <Row gutter={12}>
          <Col xs={12} md={5}>
            <Form.Item name="docketNo" label="AWB No" normalize={upper} rules={[{ required: true, message: 'AWB No is required' }]}>
              <Input id="bk-awb" disabled={openMode ? false : Boolean(loaded)} onBlur={onAwbEntered} />
            </Form.Item>
          </Col>
          <Col xs={12} md={6}>
            <Form.Item name="bookingMode" label="Mode" rules={[{ required: true, message: 'Mode is required' }]}>
              <Select options={modes} showSearch optionFilterProp="label" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item name="onAccountOf" label="On Client">
              <ClientSelect label={clientText} />
            </Form.Item>
            <Form.Item name="clientText" hidden><Input /></Form.Item>
          </Col>
          <Col xs={12} md={5}>
            {/* from the client master only: never typed, Enter skips it */}
            <Form.Item name="clientGstin" label="GSTIN"><Input readOnly tabIndex={-1} /></Form.Item>
          </Col>
          {dest.pin && (
            <Col xs={24} md={12} style={{ display: 'flex', alignItems: 'center', marginBottom: 16 }}>
              {dest.serviceable
                ? <Space wrap>{dest.area && <Tag>{dest.area}</Tag>}<Tag>{dest.city}</Tag>{dest.oda && <Tag color="orange">ODA</Tag>}</Space>
                : <Alert type="warning" showIcon message={`PIN ${dest.pin} is not in the Location Master`} />}
            </Col>
          )}
        </Row>

        <Row gutter={12} style={{ marginBottom: 12 }}>
          <Col xs={24} lg={12}>
            <PartyCard role="consigner" title="Sender (Consignor)" form={form} onPick={onPick} onMobile={onMobile} />
          </Col>
          <Col xs={24} lg={12}>
            <PartyCard role="consignee" title="Receiver (Consignee)" form={form} onPick={onPick} onMobile={onMobile} required mobileRequired />
          </Col>
        </Row>

        <Row gutter={12} align="bottom">
          <Col xs={8} md={3}>
            <Form.Item name="packets" label="Pieces" rules={[{ required: true, message: 'Pieces are required' }]}><InputNumber min={1} precision={0} style={{ width: '100%' }} inputMode="numeric" /></Form.Item>
          </Col>
          <Col xs={8} md={3}>
            <Form.Item name="saleType" label="Sale Type">
              <Select showSearch optionFilterProp="label" options={SALE_TYPES.map((o) => ({ ...o, disabled: o.value === 'CREDIT' && !onAccountOf }))} />
            </Form.Item>
          </Col>
          <Col xs={8} md={3}>
            <Form.Item name="actualWeight" label="Actual Wt" rules={[{ required: true, message: 'Actual weight is required' }]}><InputNumber min={0} step={0.1} controls={false} style={{ width: '100%' }} inputMode="decimal" /></Form.Item>
          </Col>
          <Col xs={6} md={2}><Form.Item name="dimL" label="L (cm)"><InputNumber min={0} controls={false} style={{ width: '100%' }} inputMode="decimal" /></Form.Item></Col>
          <Col xs={6} md={2}><Form.Item name="dimB" label="B (cm)"><InputNumber min={0} controls={false} style={{ width: '100%' }} inputMode="decimal" /></Form.Item></Col>
          <Col xs={6} md={2}><Form.Item name="dimH" label="H (cm)"><InputNumber min={0} controls={false} style={{ width: '100%' }} inputMode="decimal" /></Form.Item></Col>
          <Col xs={6} md={3}><Form.Item name="volDivisor" label="Divide By"><InputNumber min={1} controls={false} style={{ width: '100%' }} inputMode="numeric" /></Form.Item></Col>
          <Col xs={12} md={3}>
            <Form.Item label="Charge Wt"><Input readOnly tabIndex={-1} value={chargeWeight.toFixed(2)} /></Form.Item>
          </Col>
          <Col xs={12} md={3}>
            <Form.Item label="Freight (₹)">
              {hideRates && <Input disabled value={freightAmt ? MASK : ''} />}
              <div style={hideRates ? { display: 'none' } : undefined}>
                <Form.Item name="freightAmt" noStyle>
                  <InputNumber min={0} style={{ width: '100%' }} controls={false} inputMode="decimal" disabled={hideRates || readOnly} />
                </Form.Item>
              </div>
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={12}>
          <Col xs={12} md={4}>
            <Form.Item label="Other Charges (₹)">
              {/* opens for reading too (its boxes follow the form) */}
              <Button block disabled={false} onClick={() => setChargesOpen(true)}>{shown(otherTotal)}</Button>
            </Form.Item>
          </Col>
        </Row>
        {rateNote && <Typography.Paragraph type="secondary" style={{ marginTop: -8 }}>{rateNote}</Typography.Paragraph>}

        <Card size="small" style={{ marginBottom: 16 }}>
          <Space size="large" wrap>
            <span>Freight <b>₹{shown(totals?.freight)}</b></span>
            <span>Other <b>₹{shown(otherTotal)}</b></span>
            {totals?.totalTax > 0 && <span>GST <b>₹{shown(totals.totalTax)}</b></span>}
            <Typography.Title level={4} style={{ margin: 0 }}>Total ₹{shown(totals?.grandTotal)}</Typography.Title>
          </Space>
        </Card>

        {/* Cancel screen: the reason and the button (admin, an AWB not cancelled yet) */}
        {cancelMode && loaded && isAdmin && !cancelled && (
          <Row gutter={12} align="bottom">
            <Col xs={24} md={12}>
              <Form.Item label="Cancel Remark" required>
                <Input id="bk-cancel-remark" disabled={false} maxLength={300} value={cancelRemark} onChange={(e) => setCancelRemark(e.target.value)}
                  onPressEnter={cancelAwb} />
              </Form.Item>
            </Col>
          </Row>
        )}

        <Space wrap>
          {(!openMode || (editMode && isAdmin && loaded && !cancelled)) && (
            <Button type="primary" size="large" htmlType="submit" icon={<SaveOutlined />} loading={saving}>{editMode ? 'Update' : 'Save'}</Button>
          )}
          {cancelMode && loaded && isAdmin && !cancelled && (
            <Button danger type="primary" size="large" disabled={false} icon={<StopOutlined />} onClick={cancelAwb}>Cancel AWB</Button>
          )}
          {openMode && loaded && (
            <Button size="large" disabled={false} icon={<PrinterOutlined />} onClick={() => printLabel(loaded.header.docketNo)}>Print Label</Button>
          )}
          {!openMode && last && <Button size="large" icon={<PrinterOutlined />} onClick={() => printLabel(last)}>Reprint {last}</Button>}
        </Space>

        <Modal title="Other Charges" open={chargesOpen} onCancel={() => setChargesOpen(false)} forceRender width={760}
          footer={<Button type="primary" onClick={() => setChargesOpen(false)}>Done</Button>}>
          <Row gutter={12}>
            {OTHER_CHARGE_FIELDS.map(([k, label]) => (
              <Col key={k} xs={12} sm={8} md={6}>
                {hideRates && k === 'oda'
                  // credit: ODA comes with the Rate Master's rate — not shown either
                  ? <Form.Item label={label}><Input disabled value={MASK} /></Form.Item>
                  : <Form.Item label={label} name={['charges', k]}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>}
              </Col>
            ))}
          </Row>

        </Modal>
      </Form>
    </Card>
  );
}
