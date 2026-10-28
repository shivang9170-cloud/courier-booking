// Report screen — any report of the catalogue (server: modules/reports, list: shared/reportCatalog.js). The server sends
// the filters (with their lists), columns, KPI cards and chart; this page draws them: period with quick presets, KPI
// cards, a chart (bar / line / donut), the table with totals and docket links, and Excel / PDF / CSV export and print.
// It runs once with the default filters as soon as it opens. Every column of the table has a filter (tick the values to
// keep, with a search box); the totals, cards, chart and exports follow what the column filters leave.
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import {
  Alert, App, Button, Card, Col, DatePicker, Dropdown, Empty, Form, Input, InputNumber, Result, Row, Segmented, Select, Space, Statistic, Table,
  Tag, Typography,
} from 'antd';
import { ArrowLeftOutlined, DownloadOutlined, PlayCircleOutlined, PrinterOutlined } from '@ant-design/icons';
import { api, errorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useCompany } from '../../company/useCompany.js';
import { Bars, Donut, Lines } from '../../components/charts/Charts.jsx';
import { exportCsv, exportPdf, exportXlsx } from '../../utils/exportTable.js';

const NUMERIC = new Set(['number', 'weight', 'money', 'percent']);
const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isDateText = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v);

/** a cell / total as text */
function fmt(type, v) {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'money') return inr.format(Number(v));
  if (type === 'weight') return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (type === 'percent') return `${Number(v).toFixed(1)}%`;
  if (type === 'number') return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (type === 'date') return dayjs(v).format('DD/MM/YYYY');
  return String(v);
}
/** a KPI value: money without paise, weight with kg */
function fmtKpi(type, v) {
  const x = Number(v || 0);
  if (type === 'money') return `₹ ${x.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  if (type === 'weight') return `${x.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg`;
  if (type === 'percent') return `${x.toFixed(1)}%`;
  return x.toLocaleString('en-IN', { maximumFractionDigits: 1 });
}

const sum = (rows, key) => rows.reduce((t, r) => t + (Number(r[key]) || 0), 0);
function kpiValue(k, rows) {
  if (k.agg === 'count') return rows.length;
  if (k.agg === 'countDistinct') return new Set(rows.map((r) => r[k.key]).filter((v) => v !== null && v !== '')).size;
  if (k.agg === 'ratio') {
    const den = k.den === '__count' ? rows.length : sum(rows, k.den);
    return den ? (sum(rows, k.num) / den) * 100 : 0;
  }
  const vals = rows.map((r) => r[k.key]).filter((v) => v !== null && v !== undefined && v !== '').map(Number);
  if (k.agg === 'max') return vals.length ? Math.max(...vals) : 0;
  if (k.agg === 'avg') return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  return vals.reduce((a, b) => a + b, 0);
}

/** the chart's points: rows as they are, or summed per x (series '__count' counts rows); top N biggest */
function chartData(chart, rows) {
  let data = rows;
  if (chart.aggregate) {
    const map = new Map();
    for (const r of rows) {
      const x = r[chart.x] ?? '(blank)';
      const k = isDateText(x) ? x.slice(0, 10) : String(x);
      if (!map.has(k)) map.set(k, { [chart.x]: k, ...Object.fromEntries(chart.series.map((s) => [s.key, 0])) });
      const p = map.get(k);
      for (const s of chart.series) p[s.key] += s.key === '__count' ? 1 : Number(r[s.key]) || 0;
    }
    data = [...map.values()];
    if (data.length && isDateText(data[0][chart.x])) data.sort((a, b) => String(a[chart.x]).localeCompare(String(b[chart.x])));
    else if (!chart.keepOrder) data.sort((a, b) => b[chart.series[0].key] - a[chart.series[0].key]);
  }
  data = data.map((d) => (isDateText(d[chart.x]) ? { ...d, [chart.x]: dayjs(d[chart.x]).format('DD MMM') } : d));
  return chart.top ? data.slice(0, chart.top) : data;
}

function ReportChart({ chart, rows }) {
  const data = useMemo(() => chartData(chart, rows), [chart, rows]);
  const series = chart.series.map((s) => ({ key: s.key, label: s.label }));
  if (!data.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing to chart" />;
  if (chart.type === 'donut') return <Donut data={data} name={chart.x} value={series[0].key} height={260} />;
  if (chart.type === 'line') return <Lines data={data} x={chart.x} series={series} area height={260} />;
  return <Bars data={data} x={chart.x} series={series} stacked={chart.stacked} horizontal={chart.type === 'hbar'} height={280} labelWidth={170} />;
}

// ------------------------------------------------------------------ filters
const FY_START = () => (dayjs().month() >= 3 ? dayjs().month(3).startOf('month') : dayjs().subtract(1, 'year').month(3).startOf('month'));
const PRESETS = [
  { label: 'Today', value: [dayjs(), dayjs()] },
  { label: 'Yesterday', value: [dayjs().subtract(1, 'day'), dayjs().subtract(1, 'day')] },
  { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] },
  { label: 'This month', value: [dayjs().startOf('month'), dayjs()] },
  { label: 'Last month', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
  { label: 'Last 3 months', value: [dayjs().subtract(2, 'month').startOf('month'), dayjs()] },
  { label: 'This financial year', value: [FY_START(), dayjs()] },
];
function dateDefault(f) {
  if (f.default === 'today' || f.name === 'to' || f.name === 'asOn') return dayjs();
  if (f.default === 'yearAgo') return dayjs().subtract(11, 'month').startOf('month');
  return dayjs().startOf('month');
}

/** one filter's input; value / onChange come from its Form.Item and are passed on */
function FilterField({ f, ...field }) {
  if (f.type === 'date') return <DatePicker format="DD/MM/YYYY" allowClear={!f.required} {...field} />;
  if (f.type === 'number') return <InputNumber min={f.min} max={f.max} style={{ width: 110 }} {...field} />;
  if (f.type === 'text') return <Input allowClear style={{ width: 180 }} {...field} />;
  const options = (f.options ?? []).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
  return (
    <Select style={{ minWidth: f.type === 'select' ? 130 : 220, maxWidth: 320 }} options={options} disabled={f.locked}
      showSearch={options.length > 8} optionFilterProp="label" popupMatchSelectWidth={false} {...field} />
  );
}

// ------------------------------------------------------------------ page
export default function ReportPage() {
  const { key } = useParams();
  const { user } = useAuth();
  const company = useCompany();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [showChart, setShowChart] = useState(true);
  const [viewRows, setViewRows] = useState(null);           // the rows the column filters leave (null: all), in the table's order

  const { data: def, error } = useQuery({ queryKey: ['report-def', key, user.divCode, user.currentBranch?.code], queryFn: () => api.get(`/reports/${key}`).then((r) => r.data) });
  const hasPeriod = Boolean(def?.filters.some((f) => f.name === 'from') && def?.filters.some((f) => f.name === 'to'));
  // one branch in this copy: no branch filter (sent empty = every branch)
  const others = (def?.filters ?? []).filter((f) => f.type !== 'branch' && !(hasPeriod && (f.name === 'from' || f.name === 'to')));

  const initial = useMemo(() => {
    if (!def) return {};
    const v = {};
    for (const f of def.filters) {
      if (f.type === 'date') v[f.name] = dateDefault(f);
      else if (f.default !== undefined) v[f.name] = f.default;
      else if (['branch', 'client', 'vendor', 'mode', 'forwarder', 'destCity'].includes(f.type)) v[f.name] = '';
    }
    if (hasPeriod) v.period = [v.from, v.to];
    return v;
  }, [def, hasPeriod]);

  async function run(values) {
    const params = {};
    const all = { ...values };
    if (hasPeriod) [all.from, all.to] = values.period ?? [];
    for (const f of def.filters) {
      const v = all[f.name];
      params[f.name] = f.type === 'date' ? (v ? v.format('YYYY-MM-DD') : '') : v ?? '';
    }
    setRunning(true);
    try {
      const { data } = await api.get(`/reports/${key}/run`, { params });
      data.rows.forEach((r, i) => { r.__row = i; });   // table row key
      setResult(data);
      setViewRows(null);
      if (!data.rows.length) message.info('No records for the selected filters');
    } catch (e) {
      message.error(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  // another report opened from the menu (same page, new key): the last report's rows go at once
  useEffect(() => { setResult(null); setViewRows(null); }, [key]);

  // open with the default filters and show the report straight away
  useEffect(() => {
    if (!def) return;
    setResult(null);
    form.resetFields();
    form.setFieldsValue(initial);
    run(initial);
  }, [def]); // eslint-disable-line react-hooks/exhaustive-deps

  const cols = result?.columns ?? def?.columns ?? [];
  const tableColumns = useMemo(() => cols.map((c) => {
    // courier booking copy: no tracking screen, a docket no. is plain text
    const type = c.type === 'docket' ? 'text' : c.type;
    // the column's values as shown, each once, in order (numbers by value, dates by date, text A–Z)
    const seen = new Map();
    for (const r of result?.rows ?? []) { const text = fmt(type, r[c.key]); if (!seen.has(text)) seen.set(text, r[c.key]); }
    const values = [...seen.entries()].sort(([ta, a], [tb, b]) => (NUMERIC.has(c.type) ? (Number(a) || 0) - (Number(b) || 0)
      : c.type === 'date' ? String(a ?? '').localeCompare(String(b ?? '')) : ta.localeCompare(tb)));
    return {
      title: c.title,
      dataIndex: c.key,
      key: c.key,
      align: NUMERIC.has(c.type) ? 'right' : undefined,
      sorter: (a, b) => (NUMERIC.has(c.type) ? (Number(a[c.key]) || 0) - (Number(b[c.key]) || 0) : String(a[c.key] ?? '').localeCompare(String(b[c.key] ?? ''))),
      filters: values.slice(0, 2000).map(([text]) => ({ text: text === '' ? '(Blank)' : text, value: text })),
      filterSearch: true,
      onFilter: (value, record) => fmt(type, record[c.key]) === value,
      render: (v) => fmt(type, v),
      exportValue: (v) => fmt(type, v),
    };
  }), [cols, result]); // eslint-disable-line react-hooks/exhaustive-deps
  // what the column filters leave: the totals, cards, chart and exports follow it
  const rows = viewRows ?? result?.rows ?? [];

  const totals = useMemo(() => {
    if (!rows.length) return null;
    const t = {};
    for (const c of cols) {
      if (c.total === 'sum') t[c.key] = sum(rows, c.key);
      if (c.total === 'avg') t[c.key] = sum(rows, c.key) / rows.length;
    }
    return Object.keys(t).length ? t : null;
  }, [rows, cols]);
  const totalsText = totals && Object.fromEntries(cols.map((c) => [c.key, totals[c.key] === undefined ? '' : fmt(c.type, totals[c.key])]));

  if (error) return <Result status={error.response?.status === 403 ? 403 : 'warning'} title={errorMessage(error)} extra={<Link to="/reports">All reports</Link>} />;

  const filterText = result && def ? [
    hasPeriod && `Period: ${dayjs(result.filtersApplied.from).format('DD/MM/YYYY')} to ${dayjs(result.filtersApplied.to).format('DD/MM/YYYY')}`,
    ...others.map((f) => {
      const v = result.filtersApplied[f.name];
      if (v === undefined || v === '' || v === 'All') return null;
      const label = f.type === 'date' ? dayjs(v).format('DD/MM/YYYY') : (f.options ?? []).map((o) => (typeof o === 'object' ? o : { value: o, label: o })).find((o) => o.value === v)?.label ?? v;
      return `${f.label}: ${label}`;
    }),
  ].filter(Boolean).join(' • ') : '';
  const heading = [company?.name, user.divName].filter(Boolean).join(' • ');
  const fileName = `${key}-${dayjs().format('YYYYMMDD-HHmm')}`;
  const exportCols = cols.map((c) => ({ ...c, title: c.title, dataIndex: c.key, align: NUMERIC.has(c.type) ? 'right' : undefined,
    exportValue: (v) => fmt(c.type === 'docket' ? 'text' : c.type, v) }));

  return (
    <Card className="page-card report-page" loading={!def}
      title={def && (
        <Space size={8} wrap>
          <Link to="/reports" className="report-noprint"><ArrowLeftOutlined /></Link>
          <span>{def.title}</span>
          <Typography.Text type="secondary" style={{ fontWeight: 'normal', fontSize: 13 }}>{def.description}</Typography.Text>
        </Space>
      )}>
      <style>{`
        .report-kpi .ant-statistic-content { font-size: 20px; font-weight: 600; }
        @media print {
          .app-sider, .app-header, .app-topnav, .report-noprint, .ant-pagination, .ant-table-column-sorters .ant-table-column-sorter { display: none !important; }
          .report-print-head { display: block !important; }
          .page-card { box-shadow: none !important; border: none !important; }
        }
        .report-print-head { display: none; margin-bottom: 8px; }
      `}</style>
      {def && (
        <Form form={form} layout="inline" onFinish={run} className="report-noprint" style={{ rowGap: 8, marginBottom: 12 }}>
          {hasPeriod && (
            <Form.Item name="period" label="Period" rules={[{ required: true, message: 'Choose the period' }]}>
              <DatePicker.RangePicker format="DD/MM/YYYY" presets={PRESETS} allowClear={false} />
            </Form.Item>
          )}
          {others.map((f) => (
            <Form.Item key={f.name} name={f.name} label={f.label} rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}>
              <FilterField f={f} />
            </Form.Item>
          ))}
          <Form.Item>
            <Space wrap>
              <Button type="primary" htmlType="submit" icon={<PlayCircleOutlined />} loading={running}>Show</Button>
              <Dropdown disabled={!rows.length} menu={{ items: [
                { key: 'xlsx', label: 'Excel (.xlsx)', onClick: () => exportXlsx(fileName, def.title, cols, rows, { subtitles: [heading, filterText], totals }) },
                { key: 'pdf', label: 'PDF', onClick: () => exportPdf(fileName, def.title, exportCols, rows, { subtitle: [heading, filterText].filter(Boolean).join(' • '), totals: totalsText }) },
                { key: 'csv', label: 'CSV', onClick: () => exportCsv(fileName, exportCols, rows) },
              ] }}>
                <Button icon={<DownloadOutlined />}>Export</Button>
              </Dropdown>
              <Button icon={<PrinterOutlined />} disabled={!rows.length} onClick={() => window.print()}>Print</Button>
            </Space>
          </Form.Item>
        </Form>
      )}

      {/* the definition too: right after another report is opened it is still loading */}
      {result && def && (
        <>
          <div className="report-print-head">
            <Typography.Title level={4} style={{ margin: 0 }}>{def.title}</Typography.Title>
            <div>{heading}</div>
          </div>
          <Space size={6} wrap style={{ marginBottom: 12 }}>
            {filterText.split(' • ').filter(Boolean).map((t) => <Tag key={t}>{t}</Tag>)}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {viewRows && viewRows.length !== result.rows.length
                ? `${rows.length.toLocaleString('en-IN')} of ${result.rows.length.toLocaleString('en-IN')} rows (column filters)`
                : `${result.rows.length.toLocaleString('en-IN')} rows`} • {dayjs(result.generatedAt).format('DD/MM/YYYY HH:mm')}
            </Typography.Text>
          </Space>
          {result.truncated && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Showing the first 10,000 rows — narrow the filters to see everything." />}

          {rows.length > 0 && result.kpis?.length > 0 && (
            <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
              {result.kpis.map((k) => (
                <Col key={k.title} xs={12} md={8} lg={6} xl={Math.max(4, Math.floor(24 / result.kpis.length))}>
                  <Card size="small" className="report-kpi"><Statistic title={k.title} value={fmtKpi(k.type, kpiValue(k, rows))} /></Card>
                </Col>
              ))}
            </Row>
          )}

          {rows.length > 0 && result.chart && (
            <Card size="small" style={{ marginBottom: 12 }} className="report-noprint"
              title={<Typography.Text type="secondary">Chart</Typography.Text>}
              extra={<Segmented size="small" value={showChart ? 'Show' : 'Hide'} options={['Show', 'Hide']} onChange={(v) => setShowChart(v === 'Show')} />}>
              {showChart && <ReportChart chart={result.chart} rows={rows} />}
            </Card>
          )}

          <Table
            key={result.generatedAt}
            size="small"
            rowKey="__row"
            columns={tableColumns}
            dataSource={result.rows}
            onChange={(_, filters, __, extra) => setViewRows(Object.values(filters).some((v) => v?.length) || extra.action === 'sort' ? extra.currentDataSource : null)}
            scroll={{ x: 'max-content' }}
            sticky
            pagination={{ defaultPageSize: 50, showSizeChanger: true, pageSizeOptions: [50, 100, 500, 1000], showTotal: (t) => `${t.toLocaleString('en-IN')} rows` }}
            summary={() => totalsText && (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  {cols.map((c, i) => (
                    <Table.Summary.Cell key={c.key} index={i} align={NUMERIC.has(c.type) ? 'right' : undefined}>
                      <Typography.Text strong>{i === 0 ? 'Total' : totalsText[c.key]}</Typography.Text>
                    </Table.Summary.Cell>
                  ))}
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
        </>
      )}
    </Card>
  );
}
