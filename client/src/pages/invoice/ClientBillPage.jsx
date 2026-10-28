// Client bill — replaces Invoice/Client_Bill_GST.aspx (and the older Client_Bill.aspx). Courier booking copy: pick the
// client (On Client), the booking period and search; its unbilled courier AWBs (Cash and Credit) are listed with a filter
// on every column (Sale type, the forwarder of the manifest, destination …) and a search box over them.
// Tick AWBs one by one or all the shown ones at once ("Select all") and generate the bill. The bill is final at once
// (due for receipt); amounts come from the bookings and an AWB whose total does not add up cannot be ticked.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { App, Button, Card, Col, DatePicker, Empty, Form, Input, Row, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { CheckSquareOutlined, CloseSquareOutlined, PrinterOutlined, SaveOutlined, SearchOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { api, errorMessage } from '../../api/client.js';
import SearchSelect from '../../components/SearchSelect.jsx';
import { arrowNav } from '../../utils/arrowNav.js';

const DATE_FMT = 'DD/MM/YYYY';
const SEARCH_KEYS = ['docketNo', 'saleType', 'forwarder', 'manifestNo', 'sender', 'origin', 'receiver', 'destination', 'mode'];
const ymd = (d) => d.format('YYYY-MM-DD');
const money = (v) => Number(v || 0).toFixed(2);
export const openBillPrint = (billNo) => window.open(`/print/client-bill/${encodeURIComponent(billNo)}`, '_blank');

/** A filter on a grid column, as on the reports: tick the values to keep, with a search box; values in order, each once. */
function columnFilter(rows, key, show = (v) => v ?? '') {
  const seen = new Map();
  for (const r of rows) { const t = String(show(r[key])); if (!seen.has(t)) seen.set(t, r[key]); }
  const values = [...seen.entries()].sort(([, a], [, b]) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''))));
  return {
    filters: values.map(([t]) => ({ text: t === '' ? '(Blank)' : t, value: t })),
    filterSearch: true,
    onFilter: (value, r) => String(show(r[key])) === value,
    sorter: (a, b) => (typeof a[key] === 'number' ? a[key] - b[key] : String(a[key] ?? '').localeCompare(String(b[key] ?? ''))),
  };
}

export default function ClientBillPage() {
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const [form] = Form.useForm();
  const [client, setClient] = useState(null);
  const [rows, setRows] = useState(null);
  const [searchedAt, setSearchedAt] = useState(0);   // resets the column filters on a new search
  const [colFilters, setColFilters] = useState({});  // the grid's column filters: { key: [values] }
  const [text, setText] = useState('');              // the search box
  const [selected, setSelected] = useState([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  function pickClient(c) {
    setClient(c);
    setRows(null); setSelected([]);
    // txtCompany_TextChanged: address, due date = bill date + credit period
    form.setFieldsValue({ address: c.address, dueDate: dayjs(form.getFieldValue('billDate')).add(c.creditPeriod || 0, 'day') });
  }

  async function search() {
    if (!client) { message.warning('Select the client first'); return; }
    const v = form.getFieldsValue();
    setSearching(true);
    try {
      const { data } = await api.get('/client-bills/pending-dockets', { params: { clientCode: client.code, from: ymd(v.range[0]), to: ymd(v.range[1]) } });
      setRows(data); setColFilters({}); setText(''); setSelected([]); setSearchedAt(Date.now());
      if (!data.length) message.info('No unbilled AWBs of this client in the period');
    } catch (e) { message.error(errorMessage(e)); } finally { setSearching(false); }
  }

  const billable = (r) => !r.problems.length;
  // the search box: AWBs with the text in any of these columns
  const searched = useMemo(() => {
    const q = text.trim().toLowerCase();
    return q ? (rows ?? []).filter((r) => SEARCH_KEYS.some((k) => String(r[k] ?? '').toLowerCase().includes(q))) : (rows ?? []);
  }, [rows, text]);
  const chosen = useMemo(() => (rows ?? []).filter((r) => selected.includes(r.docketNo)), [rows, selected]);
  const t = chosen.reduce((a, r) => ({ freight: a.freight + r.freight, other: a.other + r.other, tax: a.tax + r.tax, total: a.total + r.total }),
    { freight: 0, other: 0, tax: 0, total: 0 });

  async function save() {
    let v;
    try { v = await form.validateFields(); } catch { return; }
    if (!chosen.length) { message.warning('Select at least one AWB'); return; }
    if (v.range[1].isAfter(v.billDate, 'day')) { message.warning('The period must end on or before the bill date'); return; }
    setSaving(true);
    try {
      const { data } = await api.post('/client-bills', {
        clientCode: client.code, billDate: ymd(v.billDate), dueDate: v.dueDate ? ymd(v.dueDate) : '',
        from: ymd(v.range[0]), to: ymd(v.range[1]), address: v.address || '', remarks: v.remarks || '',
        dockets: chosen.map((r) => r.docketNo),
      });
      modal.success({
        title: 'Bill generated',
        content: <>Bill no. <strong>{data.billNo}</strong> — {data.dockets} AWB(s), ₹ {money(data.totalAmount)}, due {dayjs(data.dueDate).format(DATE_FMT)}</>,
        okText: 'Print bill', onOk: () => openBillPrint(data.billNo),
      });
      await search();
    } catch (e) {
      const details = e.response?.data?.details;
      message.error(details?.length ? `${e.response.data.error}: ${details.map((d) => d.message).join('; ')}` : errorMessage(e));
    } finally { setSaving(false); }
  }

  const list = rows ?? [];
  const col = (title, key, extra = {}) => ({ title, dataIndex: key, key, ...columnFilter(list, key, extra.show), ...extra });
  const amount = (title, key) => col(title, key, { align: 'right', render: money, show: money });
  const columns = [
    col('AWB', 'docketNo', { fixed: 'left' }),
    col('Date', 'bookingDate', { render: (v) => dayjs(v).format(DATE_FMT), show: (v) => dayjs(v).format(DATE_FMT) }),
    col('Sale type', 'saleType', { render: (v) => <Tag color={v === 'Credit' ? 'blue' : 'green'}>{v}</Tag> }),
    col('Forwarder', 'forwarder'),
    col('Manifest', 'manifestNo'),
    col('Sender', 'sender'),
    col('Origin', 'origin'),
    col('Receiver', 'receiver'),
    col('Destination', 'destination'),
    col('Mode', 'mode'),
    col('Pcs', 'packages', { align: 'right' }),
    col('Chg wt', 'weight', { align: 'right' }),
    amount('Freight', 'freight'),
    amount('Other', 'other'),
    amount('GST', 'tax'),
    { ...amount('Total', 'total'), render: (v) => <strong>{money(v)}</strong> },
    {
      title: '', key: 'st', render: (_, r) => r.problems.length > 0 && <Tooltip title={r.problems.join('; ')}><Tag color="red">Check booking</Tag></Tooltip>,
    },
  ];
  // what the grid shows: the search, then the column filters; "Select all" adds every billable one of them to what is ticked
  const shown = searched.filter((r) => columns.every((c) => !colFilters[c.key]?.length || colFilters[c.key].some((v) => c.onFilter(v, r))));
  const selectShown = () => setSelected((s) => [...new Set([...s, ...shown.filter(billable).map((r) => r.docketNo)])]);

  return (
    <div className="page-card" onKeyDownCapture={arrowNav}>
      <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }} wrap>
        <Typography.Title level={3} style={{ margin: 0 }}>Client Bill</Typography.Title>
        <Button icon={<UnorderedListOutlined />} onClick={() => navigate('/invoice/client-bill/list')}>Bills</Button>
      </Space>
      <Form form={form} layout="vertical" initialValues={{ billDate: dayjs(), dueDate: dayjs(), range: [dayjs().startOf('month'), dayjs()] }}>
        <Card size="small" title="Bill" style={{ marginBottom: 12 }}>
          <Row gutter={12}>
            <Col xs={24} md={8}>
              <Form.Item label="Client" required>
                <SearchSelect placeholder="Client name or code" minChars={2} autoFocus
                  fetcher={(q) => api.get('/client-bills/clients', { params: { q } })
                    .then((r) => r.data.map((c) => ({ ...c, value: `${c.name} : ${c.code}`, label: `${c.name} : ${c.code}` })))}
                  onPick={pickClient}
                  onChange={(v) => { if (!v) { setClient(null); setRows(null); setSelected([]); } }} />
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item label="Booked from – to" name="range"><DatePicker.RangePicker format={DATE_FMT} allowClear={false} style={{ width: '100%' }} /></Form.Item>
            </Col>
            <Col xs={12} md={3}>
              <Form.Item label="Bill date" name="billDate" rules={[{ required: true }]}>
                <DatePicker format={DATE_FMT} style={{ width: '100%' }} allowClear={false}
                  disabledDate={(d) => d.isAfter(dayjs(), 'day') || d.isBefore(dayjs().subtract(10, 'day'), 'day')}
                  onChange={(d) => client && d && form.setFieldValue('dueDate', d.add(client.creditPeriod || 0, 'day'))} />
              </Form.Item>
            </Col>
            <Col xs={12} md={3}>
              <Form.Item label="Due date" name="dueDate" rules={[{ required: true, message: 'Enter the due date' }]}
                extra={client ? `Credit period ${client.creditPeriod || 0} day(s)` : undefined}>
                <DatePicker format={DATE_FMT} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} md={4}>
              <Form.Item label=" ">
                <Button type="primary" block icon={<SearchOutlined />} onClick={search} loading={searching} disabled={!client}>Search</Button>
              </Form.Item>
            </Col>
            <Col xs={24} md={12}><Form.Item label="Billing address" name="address"><Input.TextArea rows={2} maxLength={500} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item label="Remarks" name="remarks"><Input.TextArea rows={2} maxLength={500} /></Form.Item></Col>
          </Row>
        </Card>
      </Form>

      <Card size="small" title={client ? `AWBs of ${client.name}` : 'AWBs'}>
        {rows === null ? <Empty description={client ? 'Search to list the AWBs to bill' : 'Select the client first'} /> : (
          <>
            <Space wrap style={{ marginBottom: 12 }}>
              <Button icon={<CheckSquareOutlined />} onClick={selectShown} disabled={!shown.some(billable)}>
                Select all ({shown.filter(billable).length})
              </Button>
              <Button icon={<CloseSquareOutlined />} onClick={() => setSelected([])} disabled={!selected.length}>Clear</Button>
              <Input allowClear prefix={<SearchOutlined />} placeholder="Search" value={text} onChange={(e) => setText(e.target.value)}
                style={{ width: 260 }} aria-label="Search the AWBs" />
              {shown.length !== rows.length && <Typography.Text type="secondary">{shown.length} of {rows.length} AWB(s) shown</Typography.Text>}
            </Space>
            <Table key={searchedAt} size="small" rowKey="docketNo" columns={columns} dataSource={searched} scroll={{ x: 'max-content' }}
              pagination={{ defaultPageSize: 50, showSizeChanger: true, pageSizeOptions: [50, 100, 500] }}
              rowSelection={{ selectedRowKeys: selected, onChange: setSelected, preserveSelectedRowKeys: true, getCheckboxProps: (r) => ({ disabled: !billable(r) }) }}
              onChange={(_, filters) => setColFilters(filters)}
              locale={{ emptyText: 'No unbilled AWBs' }} />
            <Space style={{ marginTop: 12, width: '100%', justifyContent: 'space-between' }} wrap>
              <Typography.Text>
                Selected <strong>{chosen.length}</strong> AWB(s) · Freight ₹ {money(t.freight)} · Other ₹ {money(t.other)} · GST ₹ {money(t.tax)} · <strong>Total ₹ {money(t.total)}</strong>
              </Typography.Text>
              <Button type="primary" icon={<SaveOutlined />} onClick={save} loading={saving} disabled={!chosen.length}>Generate bill</Button>
            </Space>
          </>
        )}
      </Card>
      <Typography.Paragraph type="secondary" style={{ marginTop: 8 }}>
        <PrinterOutlined /> After saving, the bill opens for printing; it can be printed again from the bill list.
      </Typography.Paragraph>
    </div>
  );
}
