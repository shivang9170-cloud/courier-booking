// Analytics dashboard (the admin's only) — replaces MainDashboard.aspx / default.aspx. Two tabs (courier booking copy): Courier
// (AWB KPIs vs the previous period, Cash / Credit, manifests, clients, destinations, insights) and Billing & money.
// Filters: period presets or any range (one branch: no branch filter).
// Data: /api/dashboard/:section (server/src/modules/dashboard). Charts: components/charts/Charts.jsx (plain SVG).
// Every bar, slice, point, heatmap cell, KPI and table row is clickable: it opens the records behind it (DrillDrawer).
// Live mode re-reads the open tab every 30 s / 1 / 5 min; charts animate to the new numbers (ECharts), KPIs count up and glow.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Alert, Badge, Button, Card, Col, DatePicker, List, Row, Segmented, Select, Skeleton, Space, Statistic, Switch, Tabs, Typography } from 'antd';
import { BulbOutlined, ReloadOutlined, CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import { api, errorMessage } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Bars, ChartCard, Donut, Kpi, Lines, PALETTE, fmt } from '../components/charts/Charts.jsx';
import { DrillProvider, useDrill } from '../components/charts/DrillDrawer.jsx';
import HomePage from './HomePage.jsx';

const mLabel = (m) => (m ? dayjs(`${m}-01`).format('MMM YY') : '');
const dLabel = (d) => dayjs(d).format('DD MMM');
const pct = (a, b) => (b ? (a / b) * 100 : 0);
const top = (rows, k = 10) => (rows ?? []).slice(0, k);
const S = (key, label, color) => ({ key, label, color });
const View = ({ onClick }) => <Button size="small" type="link" onClick={onClick}>Records</Button>;

const LiveContext = createContext(false);
function useSection(section, filters) {
  const live = useContext(LiveContext);
  return useQuery({
    queryKey: ['dashboard', section, filters],
    queryFn: () => api.get(`/dashboard/${section}`, { params: filters }).then((r) => r.data),
    staleTime: live ? 0 : 120_000,
    refetchInterval: live || false,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,   // keep the charts on screen while new numbers load, so they animate instead of blinking
  });
}
/** Top 5 / 10 / 20 switch for the "top" lists. */
const TopN = ({ value, onChange }) => <Segmented size="small" value={value} onChange={onChange} options={[5, 10, 20]} />;
const Grid = ({ children }) => <Row gutter={[12, 12]}>{children}</Row>;
const Cell = ({ span = 'third', children }) => {
  const sizes = { third: { xs: 24, md: 12, xl: 8 }, half: { xs: 24, lg: 12 }, full: { xs: 24 }, kpi: { xs: 12, md: 8, lg: 6, xxl: 4 }, twothird: { xs: 24, xl: 16 } };
  return <Col {...sizes[span]}>{children}</Col>;
};
function Loading({ q, children }) {
  if (q.isLoading) return <Skeleton active paragraph={{ rows: 10 }} />;
  if (q.error) return <Alert type="error" showIcon message={errorMessage(q.error)} />;
  return children(q.data);
}

// ------------------------------------------------------------------ courier bookings
function Courier({ filters }) {
  const q = useSection('courier', filters);
  const drill = useDrill();
  const [n1, setN1] = useState(10); const [n2, setN2] = useState(10);
  return (
    <Loading q={q}>{(d) => {
      const k = d.kpis; const p = d.previous;
      const spark = (key) => d.daily.map((x) => x[key]);
      return (
        <Grid>
          <Cell span="kpi"><Kpi onSelect={() => drill('AWBs booked', 'awbs')} title="AWBs booked" value={k.live} prev={p.live} spark={spark('awbs')} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('AWBs booked', 'awbs')} title="Total amount" value={k.amount} prev={p.amount} format={fmt.inrShort} spark={spark('amount')} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('Cash AWBs', 'awbs', { sale_type: 'Cash' })} title="Cash" value={k.cash} prev={p.cash} format={fmt.inrShort} sub={`${k.cashAwbs} AWB(s)`} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('Credit AWBs', 'awbs', { sale_type: 'Credit' })} title="Credit" value={k.credit} prev={p.credit} format={fmt.inrShort} sub={`${k.creditAwbs} AWB(s)`} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('AWBs booked', 'awbs')} title="Charge weight" value={k.weight} prev={p.weight} format={fmt.kg} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('AWBs booked', 'awbs')} title="Avg amount / AWB" value={k.live ? k.amount / k.live : 0} prev={p.live ? p.amount / p.live : 0} format={fmt.inr} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('Manifested AWBs', 'awbs', { manifest_status: 'Manifested' })} title="Manifested AWBs" value={k.manifested} prev={p.manifested} /></Cell>
          <Cell span="kpi">
            <Kpi onSelect={() => drill('AWBs not on a manifest', 'awbs', { pending: 1 }, { allDates: true })} title="Pending manifest" value={d.pending.awbs} invert
              sub={d.pending.oldest ? `oldest booked ${dLabel(d.pending.oldest)}` : 'nothing pending'} help="AWBs of any date not put on a manifest yet" />
          </Cell>
          <Cell span="kpi"><Kpi title="Manifests made" value={k.manifests} prev={p.manifests} help="Manifests dated in the period" /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('AWBs booked', 'awbs')} title="Active On Clients" value={k.clients} prev={p.clients} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('AWBs booked', 'awbs')} title="Pieces" value={k.pcs} prev={p.pcs} /></Cell>
          <Cell span="kpi"><Kpi onSelect={() => drill('Cancelled AWBs', 'awbs', { cancelled: 1 })} title="Cancelled AWBs" value={k.cancelled} prev={p.cancelled} invert /></Cell>
          <Cell span="twothird">
            <ChartCard title="Daily Cash and Credit amount" empty={!d.daily.length}>
              <Lines data={d.daily} x="date" xFormat={dLabel} series={[S('cash', 'Cash', PALETTE[0]), S('credit', 'Credit', PALETTE[1])]} area format={fmt.inrShort}
                onSelect={(x) => drill(`AWBs booked on ${dLabel(x.date)}`, 'awbs', { date: x.date })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title="Cash vs Credit" help="Share of the amount booked" empty={!d.saleTypes.length}>
              <Donut data={d.saleTypes} value="amount" format={fmt.inr} centerLabel="amount" onSelect={(x) => drill(`${x.name} AWBs`, 'awbs', { sale_type: x.name })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title="Manifested vs not yet" help="AWBs of the period on a manifest, and those still waiting" empty={!d.manifestStatus.length}>
              <Donut data={d.manifestStatus} value="awbs" centerLabel="AWBs" onSelect={(x) => drill(`AWBs: ${x.name}`, 'awbs', { manifest_status: x.name })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title="DOX vs NONDOX" empty={!d.docTypes.length}>
              <Donut data={d.docTypes} value="awbs" centerLabel="AWBs" onSelect={(x) => drill(`${x.name} AWBs`, 'awbs', { doc_type: x.name })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title="AWBs by mode" empty={!d.modes.length}>
              <Bars data={d.modes} x="name" series={[S('awbs', 'AWBs', PALETTE[4])]} format={fmt.num} onSelect={(x) => drill(`AWBs by ${x.name}`, 'awbs', { mode_name: x.name })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title={`Top ${n1} On Clients by amount`} extra={<TopN value={n1} onChange={setN1} />} empty={!d.clients.length}>
              <Bars data={top(d.clients, n1)} x="name" horizontal series={[S('amount', 'Amount')]} format={fmt.inrShort} onSelect={(x) => drill(`AWBs of ${x.name}`, 'awbs', { on_client: x.name })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title={`Top ${n2} destinations`} extra={<TopN value={n2} onChange={setN2} />} empty={!d.destinations.length}>
              <Bars data={top(d.destinations, n2)} x="name" horizontal series={[S('awbs', 'AWBs', PALETTE[5])]} format={fmt.num} onSelect={(x) => drill(`AWBs to ${x.name}`, 'awbs', { destination: x.name })} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title="AWBs by forwarder" help="AWBs of the period by the forwarder of their manifest" empty={!d.forwarders.length}>
              <Bars data={d.forwarders} x="name" horizontal series={[S('awbs', 'AWBs', PALETTE[7])]} format={fmt.num}
                colorBy={(r) => (r.name === 'Not manifested yet' ? PALETTE[3] : PALETTE[7])}
                onSelect={(x) => drill(`AWBs: ${x.name}`, 'awbs', { forwarder_n: x.name })} />
            </ChartCard>
          </Cell>
          <Cell span="twothird">
            <ChartCard title="Insights" help="Findings worked out from the numbers of this period">
              <List size="small" dataSource={d.insights} locale={{ emptyText: 'Not enough data for insights' }}
                renderItem={(i) => (
                  <List.Item>
                    <Space align="start">
                      {i.type === 'good' ? <CheckCircleOutlined style={{ color: PALETTE[1] }} /> : i.type === 'bad' ? <WarningOutlined style={{ color: PALETTE[3] }} /> : <BulbOutlined style={{ color: PALETTE[2] }} />}
                      <span>{i.text}</span>
                    </Space>
                  </List.Item>
                )} />
            </ChartCard>
          </Cell>
          <Cell>
            <ChartCard title="Weight bands" help="How many AWBs fall in each charge-weight band" empty={!d.weightBands.length}>
              <Bars data={d.weightBands} x="band" series={[S('awbs', 'AWBs', PALETTE[5])]} format={fmt.num} onSelect={(x) => drill(`AWBs of ${x.band}`, 'awbs', { weight_band: x.band })} />
            </ChartCard>
          </Cell>
        </Grid>
      );
    }}</Loading>
  );
}

// ------------------------------------------------------------------ billing and money
function Billing({ filters }) {
  const q = useSection('billing', filters);
  const drill = useDrill();
  const [no, setNo] = useState(10);
  return (
    <Loading q={q}>{(d) => {
      const bvc = d.billedVsCollected.map((m) => ({ ...m, label: mLabel(m.month), eff: pct(m.collected, m.billed) }));
      const lag = d.lags;
      return (
        <Grid>
          <Cell span="half">
            <ChartCard title="Billed vs collected by month" empty={!bvc.length}>
              <Bars data={bvc} x="label" series={[S('billed', 'Billed', PALETTE[0]), S('collected', 'Collected', PALETTE[1])]} format={fmt.inrShort}
                onSelect={(x, s) => (s.key === 'billed' ? drill(`Bills of ${x.label}`, 'bills', { month: x.month }) : drill(`Receipts of ${x.label}`, 'receipts', { month: x.month }))} />
            </ChartCard>
          </Cell>
          <Cell span="half">
            <ChartCard title="Collection efficiency" help="Collected (incl. TDS) as % of billed in the same month" empty={!bvc.length}>
              <Lines data={bvc} x="label" series={[S('eff', 'Collected / billed %', PALETTE[1])]} format={fmt.pct} onSelect={(x) => drill(`Receipts of ${x.label}`, 'receipts', { month: x.month })} />
            </ChartCard>
          </Cell>
          <Cell><ChartCard title="Bill status (amount)" empty={!d.statuses.length}><Donut data={d.statuses} value="amount" format={fmt.inr} centerLabel="billed" onSelect={(x) => drill(`Bills: ${x.name}`, 'bills', { status: x.name })} /></ChartCard></Cell>
          <Cell><ChartCard title="Receivables ageing" help="Unpaid amount by days past the due date" empty={!d.ageing.length}><Bars data={d.ageing} x="bucket" series={[S('amount', 'Outstanding', PALETTE[3])]} format={fmt.inrShort} colorBy={(r) => PALETTE[[1, 2, 7, 3, 3][r.o - 1] ?? 0]} onSelect={(x) => drill(`Outstanding bills: ${x.bucket}`, 'bills', { outstanding: 1, overdue_bucket: x.bucket }, { allDates: true })} /></ChartCard></Cell>
          <Cell><ChartCard title="Top outstanding clients" extra={<TopN value={no} onChange={setNo} />} empty={!d.outstandingClients.length}><Bars data={top(d.outstandingClients, no)} x="name" horizontal series={[S('due', 'Due', PALETTE[3])]} format={fmt.inrShort} onSelect={(x) => drill(`Outstanding bills of ${x.name}`, 'bills', { outstanding: 1, client_name: x.name }, { allDates: true })} /></ChartCard></Cell>
          <Cell><ChartCard title="Collections by payment mode" empty={!d.modes.length}><Donut data={d.modes} value="amount" format={fmt.inr} centerLabel="received" onSelect={(x) => drill(`Receipts by ${x.name}`, 'receipts', { mode_n: x.name })} /></ChartCard></Cell>
          <Cell><ChartCard title="TDS and deductions by month" empty={!d.tdsMonthly.length}><Bars data={d.tdsMonthly.map((x) => ({ ...x, label: mLabel(x.month) }))} x="label" stacked series={[S('tds', 'TDS', PALETTE[4]), S('deduction', 'Deduction', PALETTE[7])]} format={fmt.inrShort} onSelect={(x) => drill(`Receipts of ${x.label}`, 'receipts', { month: x.month })} /></ChartCard></Cell>
          <Cell>
            <ChartCard title="Billing cycle (average days)" extra={<View onClick={() => drill('Client bills', 'bills')} />}>
              <Row gutter={[12, 12]}>
                <Col span={12}><Statistic title="Period end → bill" value={lag.days_to_bill ?? 0} precision={1} suffix="d" /></Col>
                <Col span={12}><Statistic title="Bill → paid (DSO)" value={lag.days_to_collect ?? 0} precision={1} suffix="d" /></Col>
              </Row>
            </ChartCard>
          </Cell>
          <Cell><ChartCard title="Bill size distribution" empty={!d.billSizes.length}><Bars data={d.billSizes} x="band" series={[S('bills', 'Bills', PALETTE[8])]} format={fmt.num} onSelect={(x) => drill(`Bills of ${x.band}`, 'bills', { size_band: x.band })} /></ChartCard></Cell>
        </Grid>
      );
    }}</Loading>
  );
}

// ------------------------------------------------------------------ page
function presets(fy) {
  const t = dayjs();
  const [y] = String(fy || '').split('-').map(Number);
  const fyStart = y ? dayjs(`${y}-04-01`) : t.startOf('year');
  const fyEnd = fyStart.add(1, 'year').subtract(1, 'day');
  return {
    month: [t.startOf('month'), t], d30: [t.subtract(29, 'day'), t], d90: [t.subtract(89, 'day'), t],
    fy: [fyStart, fyEnd.isAfter(t) ? t : fyEnd], m12: [t.subtract(1, 'year').add(1, 'day'), t],
  };
}

/** The analytics dashboard is the admin's only (the API refuses everyone else); every other login gets its home page. */
export default function DashboardPage() {
  const { user } = useAuth();
  return user.role === 'admin' ? <AnalyticsDashboard /> : <HomePage />;
}

function AnalyticsDashboard() {
  const { user } = useAuth();
  const [preset, setPreset] = useState('d90');
  const ranges = useMemo(() => presets(user.financialYear), [user.financialYear]);
  const [range, setRange] = useState(ranges.d90);
  const [tab, setTab] = useState('courier');
  const [live, setLive] = useState(false);
  const [every, setEvery] = useState(60_000);
  const [updated, setUpdated] = useState(null);
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: ['dashboard'] });
  const wasFetching = useRef(0);
  useEffect(() => { if (wasFetching.current && !fetching) setUpdated(new Date()); wasFetching.current = fetching; }, [fetching]);
  // in live mode a relative period moves with the clock (e.g. "30 days" keeps ending today)
  useEffect(() => {
    if (!live || preset === 'custom') return undefined;
    const id = setInterval(() => { const r = presets(user.financialYear)[preset]; if (r && !r[1].isSame(range[1], 'day')) setRange(r); }, 60_000);
    return () => clearInterval(id);
  }, [live, preset, range, user.financialYear]);
  // one branch in this copy: always every branch's data
  const filters = { from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD'), scope: 'all' };

  return (
    <div className="page-card">
      <Space wrap align="center" style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>Welcome, {user.userName || user.userId}</Typography.Title>
          <Typography.Text type="secondary">{user.divName} · FY {user.financialYear}</Typography.Text>
        </div>
      </Space>
      <Card size="small" style={{ marginBottom: 12 }}>
        <Space wrap>
          <Segmented value={preset} onChange={(v) => { setPreset(v); if (ranges[v]) setRange(ranges[v]); }}
            options={[{ value: 'month', label: 'This month' }, { value: 'd30', label: '30 days' }, { value: 'd90', label: '90 days' },
            { value: 'fy', label: 'This FY' }, { value: 'm12', label: '12 months' }, { value: 'custom', label: 'Custom' }]} />
          <DatePicker.RangePicker value={range} format="DD/MM/YYYY" allowClear={false} disabledDate={(d) => d.isAfter(dayjs(), 'day')}
            onChange={(v) => { if (v) { setRange(v); setPreset('custom'); } }} />
          <Space size={6}>
            <Switch checked={live} onChange={setLive} checkedChildren="Live" unCheckedChildren="Live" aria-label="Live auto-refresh" />
            <Select size="small" value={every} onChange={setEvery} disabled={!live} style={{ width: 92 }} aria-label="Refresh every"
              options={[{ value: 30_000, label: 'every 30 s' }, { value: 60_000, label: 'every 1 min' }, { value: 300_000, label: 'every 5 min' }]} />
            <Button size="small" icon={<ReloadOutlined spin={Boolean(fetching)} />} onClick={() => queryClient.invalidateQueries({ queryKey: ['dashboard'] })}>Refresh</Button>
            {updated && <Badge status={live ? 'processing' : 'default'} text={<Typography.Text type="secondary" style={{ fontSize: 12 }}>updated {dayjs(updated).format('HH:mm:ss')}</Typography.Text>} />}
          </Space>
        </Space>
      </Card>
      <LiveContext.Provider value={live ? every : false}>
        <DrillProvider filters={filters}>
          <Tabs activeKey={tab} onChange={setTab} destroyOnHidden items={[
            { key: 'courier', label: 'Courier', children: <Courier filters={filters} /> },
            { key: 'billing', label: 'Billing & money', children: <Billing filters={filters} /> },
          ]} />
        </DrillProvider>
      </LiveContext.Provider>
    </div>
  );
}
