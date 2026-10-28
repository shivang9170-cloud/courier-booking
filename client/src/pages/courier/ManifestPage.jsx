// Manifest — the bookings handed to a forwarder (API: /api/courier/manifests, server/src/modules/courier/manifest.*).
//   Header: manifest no. (the next one; an existing no. + Enter opens it to change), date, forwarder (Forwarder Master),
//   destination (a city of the city master), the forwarder's mode.
//   AWB line: typing lists the pending AWBs that match (as the client box lists clients); Enter / a click picks
//   one, or an AWB typed whole + Enter, fills the line (the booking's pieces, weight and amount — a credit booking's as
//   •••; nothing is changed here, the whole booking goes); the next Enter adds it to the grid; Enter on the empty AWB box
//   goes to Save. An AWB that is not a
//   booking, is cancelled, is on another manifest or is already in the grid is refused. "Pending" lists the
//   bookings on no manifest yet to add several at once.
import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, AutoComplete, Button, Card, Col, DatePicker, Form, Input, InputNumber, Modal, Row, Select, Space, Table, Tag, Typography } from 'antd';
import { DeleteOutlined, SaveOutlined } from '@ant-design/icons';
import { api, errorMessage, get } from '../../api/client.js';
import { arrowNav } from '../../utils/arrowNav.js';
import CitySelect from './CitySelect.jsx';

const MASK = '•••';
const num = (v) => Number(v) || 0;
const money = (v) => num(v).toFixed(2);
const kg = (v) => num(v).toFixed(2);
const amountOf = (r) => (r.saleType === 'CREDIT' ? MASK : money(r.amount));
const SALE_TAG = { CASH: <Tag color="green">Cash</Tag>, CREDIT: <Tag color="blue">Credit</Tag> };
const BLANK_LINE = { awb: '', item: null };
const awbBox = () => document.getElementById('mf-awb');
const saveButton = () => document.getElementById('mf-save');

export default function ManifestPage() {
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [rows, setRows] = useState([]);
  const [line, setLine] = useState(BLANK_LINE);
  const [loaded, setLoaded] = useState(null);               // the manifest no. opened to change
  const [destName, setDestName] = useState('');             // the opened manifest's destination city name
  const [saving, setSaving] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [picked, setPicked] = useState([]);

  const { data: opts, refetch: refetchOptions } = useQuery({ queryKey: ['manifest-options'], queryFn: () => get('/courier/manifests/options') });
  // the pending bookings: the AWB box's list and the Pending window
  const pending = useQuery({ queryKey: ['manifest-pending'], queryFn: () => get('/courier/manifests/pending') });
  const awbOptions = useMemo(() => {
    const typed = line.awb.trim().toUpperCase();
    if (!typed || line.item?.docketNo === typed) return [];
    const have = new Set(rows.map((r) => r.docketNo));
    return (pending.data ?? []).filter((p) => p.docketNo.includes(typed) && !have.has(p.docketNo)).slice(0, 30).map((p) => ({
      value: p.docketNo, item: p,
      label: <Space size={6}><b>{p.docketNo}</b><span>{p.destination}</span>{SALE_TAG[p.saleType]}</Space>,
    }));
  }, [line.awb, line.item, pending.data, rows]);

  // ------------------------------------------------------------------ new / open
  function startNew(nextNo = opts?.nextNo) {
    form.resetFields();
    form.setFieldsValue({ manifestNo: nextNo, manifestDate: dayjs() });
    setRows([]); setLine(BLANK_LINE); setLoaded(null); setDestName('');
  }
  useEffect(() => { if (opts && !loaded && !rows.length) form.setFieldsValue({ manifestNo: opts.nextNo, manifestDate: form.getFieldValue('manifestDate') ?? dayjs() }); }, [opts]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openManifest(no) {
    try {
      const m = await get(`/courier/manifests/${no}`);
      setDestName(m.destinationName);
      form.setFieldsValue({ manifestNo: m.manifestNo, manifestDate: dayjs(m.manifestDate), forwarder: m.forwarder, destination: m.destination || undefined, mode: m.mode || undefined });
      setRows(m.items); setLine(BLANK_LINE); setLoaded(m.manifestNo);
      message.info(`Manifest ${m.manifestNo} opened`);
      setTimeout(() => awbBox()?.focus(), 50);
    } catch (e) { message.error(errorMessage(e)); }
  }

  /** Enter on the manifest no.: another no. than the next one opens that manifest */
  function onManifestNo() {
    const no = Number(form.getFieldValue('manifestNo'));
    if (no && no !== opts?.nextNo && no !== loaded) openManifest(no);
    else if (no === opts?.nextNo && loaded) startNew();
  }

  // ------------------------------------------------------------------ the AWB line
  /** the AWB typed (Enter, or leaving the box): its booking, or why it cannot go on (shown under the box) */
  async function lookupAwb({ leaving = false } = {}) {
    const awb = line.awb.trim().toUpperCase();
    if (!awb || line.item?.docketNo === awb) return;
    if (rows.some((r) => r.docketNo === awb)) { setLine({ ...BLANK_LINE, awb, error: `AWB ${awb} is already in the list` }); return; }
    try {
      const item = await get(`/courier/manifests/awb/${encodeURIComponent(awb)}`, { manifestNo: loaded ?? 0 });
      setLine({ awb, item });
    } catch (e) {
      setLine({ ...BLANK_LINE, awb, error: errorMessage(e) });
      if (!leaving) setTimeout(() => awbBox()?.select(), 30);
    }
  }

  /** a pending AWB picked from the box's list */
  function pickPending(item) {
    setLine({ awb: item.docketNo, item });
  }

  /** Enter on the AWB box (its list closed): the AWB looked up, then added; empty box: on to Save */
  function onAwbEnter() {
    const awb = line.awb.trim().toUpperCase();
    if (!awb) { saveButton()?.focus(); return; }
    if (line.item?.docketNo === awb) addLine(); else lookupAwb();
  }

  /** the AWB line into the grid; on a saved manifest it is saved at once */
  async function addLine() {
    const { item } = line;
    if (!item) { awbBox()?.focus(); return; }
    if (loaded) {
      try {
        const { data } = await api.post(`/courier/manifests/${loaded}/items`, { docketNo: item.docketNo });
        setRows((list) => [...list, data]);
        refreshPending();
      } catch (e) { setLine({ ...line, error: errorMessage(e) }); return; }
    } else {
      setRows((list) => [...list, item]);
    }
    setLine(BLANK_LINE);
    setTimeout(() => awbBox()?.focus(), 30);
  }

  async function addPending() {
    const have = new Set(rows.map((r) => r.docketNo));
    const add = (pending.data ?? []).filter((p) => picked.includes(p.docketNo) && !have.has(p.docketNo));
    setPicked([]); setPendingOpen(false);
    if (!loaded) { setRows((list) => [...list, ...add]); return; }
    // a saved manifest: each one saved at once
    for (const p of add) {
      try {
        const { data } = await api.post(`/courier/manifests/${loaded}/items`, { docketNo: p.docketNo });
        setRows((list) => [...list, data]);
      } catch (e) { message.error(errorMessage(e)); }
    }
    refreshPending();
  }

  /** the pending count and list after a saved manifest changed */
  function refreshPending() {
    refetchOptions();
    queryClient.invalidateQueries({ queryKey: ['manifest-pending'] });
  }

  // ------------------------------------------------------------------ save
  async function save() {
    if (saving) return;
    let h;
    try { h = await form.validateFields(); } catch { message.error('Please fill in the required fields'); return; }
    if (!rows.length) { message.error('Add at least one AWB'); return; }
    const body = {
      manifestDate: h.manifestDate.format('YYYY-MM-DD'), forwarder: h.forwarder, destination: h.destination, mode: h.mode,
      items: rows.map((r) => ({ docketNo: r.docketNo })),
    };
    setSaving(true);
    try {
      const { data } = loaded ? await api.put(`/courier/manifests/${loaded}`, body) : await api.post('/courier/manifests', body);
      message.success(data.message);
      queryClient.invalidateQueries({ queryKey: ['manifest-pending'] });
      const { data: fresh } = await refetchOptions();
      startNew(fresh?.nextNo);
    } catch (e) {
      const details = e.response?.data?.details;
      message.error(details?.length ? details.map((d) => d.message).join('; ') : errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  /** Enter moves through the header boxes, then to the AWB */
  function headerEnter(e) {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (!(t instanceof HTMLElement) || t.getAttribute('aria-expanded') === 'true') return;
    const boxes = [...e.currentTarget.querySelectorAll('input')].filter((el) => !el.disabled && el.offsetParent !== null && (!el.readOnly || el.closest('.ant-select, .ant-picker')));
    const i = boxes.indexOf(t);
    if (i < 0) return;
    e.preventDefault();
    if (t.id === 'manifestNo') onManifestNo();
    const next = boxes[i + 1];
    if (next) next.focus(); else awbBox()?.focus();
  }

  const totals = useMemo(() => ({
    awb: rows.length,
    pcs: rows.reduce((a, r) => a + num(r.pcs), 0),
    weight: rows.reduce((a, r) => a + num(r.weight), 0),
    cash: rows.filter((r) => r.saleType === 'CASH').reduce((a, r) => a + num(r.amount), 0),
    credit: rows.filter((r) => r.saleType === 'CREDIT').length,
  }), [rows]);

  // on a saved manifest the AWB comes off at once and is pending again
  const removeRow = (docketNo) => modal.confirm({
    title: `Remove AWB ${docketNo} from the manifest?`, okText: 'Remove', cancelText: 'Cancel', autoFocusButton: 'cancel',
    onOk: async () => {
      if (loaded) {
        try {
          const { data } = await api.delete(`/courier/manifests/${loaded}/items/${encodeURIComponent(docketNo)}`);
          message.success(data.message);
          refreshPending();
        } catch (e) { message.error(errorMessage(e)); return; }
      }
      setRows((list) => list.filter((r) => r.docketNo !== docketNo));
    },
  });

  const it = line.item;
  return (
    <Card className="page-card" onKeyDownCapture={arrowNav} title={loaded ? `Manifest ${loaded}` : 'Manifest'}
      extra={<Space>
        <Button onClick={() => setPendingOpen(true)}>Pending ({opts?.pending ?? 0})</Button>
        {loaded && <Button onClick={() => startNew()}>New Manifest</Button>}
      </Space>}>
      <Form form={form} layout="vertical" onKeyDown={headerEnter}>
        <Row gutter={12}>
          <Col xs={12} md={3}>
            <Form.Item name="manifestNo" label="Manifest" rules={[{ required: true, message: 'Manifest No is required' }]}>
              <InputNumber min={1} precision={0} controls={false} style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={12} md={4}>
            <Form.Item name="manifestDate" label="Date" rules={[{ required: true, message: 'Date is required' }]}>
              <DatePicker format="DD/MM/YYYY" allowClear={false} style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={24} md={6}>
            <Form.Item name="forwarder" label="Forwarder" rules={[{ required: true, message: 'Forwarder is required' }]}>
              <Select showSearch optionFilterProp="label" options={opts?.forwarders ?? []} />
            </Form.Item>
          </Col>
          <Col xs={12} md={6}>
            <Form.Item name="destination" label="Destination" rules={[{ required: true, message: 'Destination is required' }]}>
              <CitySelect label={destName} />
            </Form.Item>
          </Col>
          <Col xs={12} md={5}>
            <Form.Item name="mode" label="Mode" rules={[{ required: true, message: 'Mode is required' }]}>
              <Select showSearch optionFilterProp="label" options={opts?.modes ?? []} />
            </Form.Item>
          </Col>
        </Row>
      </Form>

      {/* ---------------------------------------------------------------- the AWB line (labels as the header's) */}
      <Form layout="vertical" component="div">
        <Row gutter={12} align="bottom">
          <Col xs={12} md={5}>
            <Form.Item label="AWB" validateStatus={line.error ? 'error' : undefined} help={line.error}>
              {/* the list open: Enter picks the highlighted AWB; closed: Enter looks the typed AWB up */}
              <AutoComplete id="mf-awb" value={line.awb} options={awbOptions} defaultActiveFirstOption popupMatchSelectWidth={false}
                onChange={(v) => { const awb = String(v ?? '').toUpperCase(); setLine((cur) => (cur.item?.docketNo === awb ? cur : { ...BLANK_LINE, awb })); }}
                onSelect={(_, o) => pickPending(o.item)}>
                <Input onPressEnter={(e) => { if (e.currentTarget.getAttribute('aria-expanded') !== 'true') onAwbEnter(); }}
                  onBlur={() => lookupAwb({ leaving: true })} />
              </AutoComplete>
            </Form.Item>
          </Col>
          <Col xs={6} md={3}><Form.Item label="Pcs"><Input readOnly tabIndex={-1} value={it ? it.pcs : ''} /></Form.Item></Col>
          <Col xs={6} md={3}><Form.Item label="Wt."><Input readOnly tabIndex={-1} value={it ? kg(it.weight) : ''} /></Form.Item></Col>
          <Col xs={6} md={4}><Form.Item label="Amount"><Input readOnly tabIndex={-1} value={it ? amountOf(it) : ''} /></Form.Item></Col>
          <Col xs={6} md={9}>
            <Form.Item>{it && <Space>{SALE_TAG[it.saleType]}<Typography.Text type="secondary">{it.destination}</Typography.Text></Space>}</Form.Item>
          </Col>
        </Row>
      </Form>

      <Table
        size="small"
        rowKey="docketNo"
        dataSource={rows}
        pagination={false}
        scroll={{ x: 'max-content', y: 420 }}
        locale={{ emptyText: 'No AWB added' }}
        columns={[
          { title: '#', key: 'sn', width: 50, render: (_, __, i) => i + 1 },
          { title: 'AWB', dataIndex: 'docketNo' },
          { title: 'Date', dataIndex: 'bookingDate', render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '') },
          { title: 'Destination', dataIndex: 'destination' },
          { title: 'Consignee', dataIndex: 'consignee' },
          { title: 'Sale Type', dataIndex: 'saleType', render: (v) => SALE_TAG[v] },
          { title: 'Pcs', dataIndex: 'pcs', align: 'right' },
          { title: 'Wt.', dataIndex: 'weight', align: 'right', render: kg },
          { title: 'Amount', key: 'amount', align: 'right', render: (_, r) => amountOf(r) },
          { title: '', key: 'x', width: 44, render: (_, r) => <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => removeRow(r.docketNo)} aria-label={`Remove ${r.docketNo}`} /> },
        ]}
        summary={() => (rows.length ? (
          <Table.Summary fixed>
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={5}><b>{totals.awb} AWB</b></Table.Summary.Cell>
              <Table.Summary.Cell index={5}>{totals.credit ? `${totals.credit} Credit` : ''}</Table.Summary.Cell>
              <Table.Summary.Cell index={6} align="right"><b>{totals.pcs}</b></Table.Summary.Cell>
              <Table.Summary.Cell index={7} align="right"><b>{kg(totals.weight)}</b></Table.Summary.Cell>
              <Table.Summary.Cell index={8} align="right"><b>{money(totals.cash)}</b></Table.Summary.Cell>
              <Table.Summary.Cell index={9} />
            </Table.Summary.Row>
          </Table.Summary>
        ) : null)}
      />

      <Space style={{ marginTop: 16 }}>
        <Button id="mf-save" type="primary" size="large" icon={<SaveOutlined />} loading={saving} onClick={save}>{loaded ? 'Update' : 'Save'}</Button>
      </Space>

      <Modal title="Pending Forward Bookings" open={pendingOpen} width={860} onCancel={() => { setPendingOpen(false); setPicked([]); }}
        okText={`Add (${picked.length})`} okButtonProps={{ disabled: !picked.length }} onOk={addPending} cancelText="Close">
        <Table
          size="small"
          rowKey="docketNo"
          loading={pending.isFetching}
          dataSource={(pending.data ?? []).filter((p) => !rows.some((r) => r.docketNo === p.docketNo))}
          pagination={{ defaultPageSize: 20, showSizeChanger: true }}
          rowSelection={{ selectedRowKeys: picked, onChange: setPicked }}
          columns={[
            { title: 'AWB', dataIndex: 'docketNo' },
            { title: 'Date', dataIndex: 'bookingDate', render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '') },
            { title: 'Destination', dataIndex: 'destination' },
            { title: 'Consignee', dataIndex: 'consignee' },
            { title: 'Sale Type', dataIndex: 'saleType', render: (v) => SALE_TAG[v] },
            { title: 'Pcs', dataIndex: 'pcs', align: 'right' },
            { title: 'Wt.', dataIndex: 'weight', align: 'right', render: kg },
            { title: 'Amount', key: 'amount', align: 'right', render: (_, r) => amountOf(r) },
          ]}
        />
      </Modal>
    </Card>
  );
}
