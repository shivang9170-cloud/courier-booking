// Replaces login.aspx / Login2.aspx. Courier booking copy: only the admin and staff sign in here (employee login — the
// admin is an employee login too), so there is no "Login as" choice. Premium red and white with motion (login.css):
// the brand, a rotating line and a route a truck runs along on the left; the sign-in card on the right. The division box
// shows only when there is more than one division.
import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Input, Select } from 'antd';
import { Form } from 'antd/es/index.js';   // the plain antd Form — not the UI preset's (no desktop grid cells here)
import {
  ArrowRightOutlined, ContainerOutlined, FileDoneOutlined, LineChartOutlined, LockOutlined, SafetyCertificateOutlined,
  ThunderboltOutlined, UserOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api, errorMessage } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import ThemePicker from '../theme/ThemePicker.jsx';
import './login.css';

const WORDS = ['booked in seconds.', 'on the right manifest.', 'billed on time.', 'counted in your reports.'];
const FEATURES = [
  [ThunderboltOutlined, 'Fast booking'], [ContainerOutlined, 'Manifests'], [FileDoneOutlined, 'GST bills'], [LineChartOutlined, 'Live reports'],
];
// the parcels drifting up behind the page: left %, size px, seconds to rise, delay, turn
const PARCELS = [
  [4, 34, 19, 0, 160], [12, 22, 15, 6, -120], [21, 46, 24, 3, 220], [30, 18, 13, 9, 90], [41, 30, 21, 12, -200],
  [52, 24, 17, 2, 140], [60, 40, 23, 8, -160], [69, 20, 14, 5, 110], [78, 36, 20, 11, -240], [87, 26, 16, 1, 180], [94, 44, 25, 7, -140],
];
const ROUTE = 'M 40 200 C 100 120, 150 110, 200 150 S 300 205, 350 140 S 460 50, 560 80';
const STOPS = [[40, 200, 'Booked'], [200, 150, 'Manifested'], [350, 140, 'In transit'], [560, 80, 'Delivered']];
const SKY = 'M 10 70 Q 300 -25 595 35';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** the route: drawn in on load, dashes flowing along it, the four stops popping in and a truck running it; a plane above */
function RouteScene() {
  return (
    <svg className="lx-scene" viewBox="0 0 600 240" role="img" aria-label="A parcel's journey: booked, manifested, in transit, delivered">
      <defs>
        <linearGradient id="lx-route-grad" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#ffd0d6" /><stop offset=".5" stopColor="#ffffff" /><stop offset="1" stopColor="#ff8c9b" />
        </linearGradient>
      </defs>
      <path className="lx-plane-trail" d={SKY} />
      <g className="lx-plane-group">
        <path className="lx-plane" d="M-13 0 L9 -1.6 Q14 0 9 1.6 Z M-1 -1 L-7 -10 L-4 -10 L5 -1 Z M-1 1 L-7 10 L-4 10 L5 1 Z M-11 0 L-15 -5 L-12.5 -5 L-8 0 Z" />
        <animateMotion dur="13s" repeatCount="indefinite" rotate="auto" path={SKY} />
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.9;1" dur="13s" repeatCount="indefinite" />
      </g>
      <path className="lx-route-base" d={ROUTE} />
      <path className="lx-route-draw" d={ROUTE} />
      <path className="lx-route-flow" d={ROUTE} />
      {STOPS.map(([x, y, label], i) => (
        <g key={label} className="lx-pin" style={{ '--i': i }}>
          <circle className="lx-pin-ring" cx={x} cy={y} r="6" />
          <circle className="lx-pin-dot" cx={x} cy={y} r="6" />
          <text className="lx-pin-label" x={x} y={y + 28}>{label}</text>
        </g>
      ))}
      <g className="lx-truck">
        <g transform="translate(-17 -21)">
          <rect className="lx-truck-body" x="0" y="0" width="22" height="15" rx="2.5" />
          <rect className="lx-truck-stripe" x="0" y="9" width="22" height="2.5" />
          <path className="lx-truck-cab" d="M23 4 h6 l5 5 v6 h-11 z" />
          <path className="lx-truck-window" d="M25 5.5 h3.5 l3 3 h-6.5 z" />
          <circle className="lx-truck-wheel" cx="6" cy="16" r="3.2" />
          <circle className="lx-truck-wheel" cx="27" cy="16" r="3.2" />
        </g>
        <animateMotion dur="9s" begin="1.2s" repeatCount="indefinite" rotate="auto" path={ROUTE} />
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.06;0.92;1" dur="9s" begin="1.2s" repeatCount="indefinite" />
      </g>
    </svg>
  );
}

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form] = Form.useForm();
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const { data: options, isLoading, error: optionsError } = useQuery({
    queryKey: ['login-options'],
    queryFn: () => api.get('/auth/options').then((r) => r.data),
  });

  useEffect(() => {
    if (!options) return;
    form.setFieldsValue({
      divCode: form.getFieldValue('divCode') ?? options.divisions[0]?.DivCode,
      financialYear: form.getFieldValue('financialYear') ?? options.financialYears[0]?.Financial_Year,
    });
  }, [options, form]);

  // the company of the chosen division (Company Master): its name and logo head the page
  const divCode = Form.useWatch('divCode', form);
  const division = options?.divisions.find((d) => d.DivCode === divCode) ?? options?.divisions[0];
  const companyName = division?.CompanyName || 'ERP';
  const manyDivisions = (options?.divisions.length ?? 0) > 1;
  useEffect(() => { document.title = companyName; }, [companyName]);

  if (user) return <Navigate to={location.state?.from?.pathname || '/'} replace />;

  const onFinish = async (values) => {
    setError(null);
    setSubmitting(true);
    try {
      await login({ ...values, loginType: 'employee' });
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setShake(true);
    } finally {
      setSubmitting(false);
    }
  };
  const onCaps = (e) => setCapsLock(Boolean(e.getModifierState?.('CapsLock')));
  const mark = division?.CompanyLogo ? <img src={division.CompanyLogo} alt="" /> : '🚚';

  return (
    <div className="lx">
      <div className="lx-bg" aria-hidden="true">
        <span className="lx-blob b1" /><span className="lx-blob b2" /><span className="lx-blob b3" />
        {PARCELS.map(([x, s, d, delay, r]) => (
          <span key={`${x}-${s}`} className="lx-parcel" style={{ '--x': `${x}%`, '--s': `${s}px`, '--d': `${d}s`, '--delay': `-${delay}s`, '--r': `${r}deg` }} />
        ))}
      </div>
      <div className="lx-theme"><ThemePicker type="default" /></div>

      <section className="lx-hero">
        <div className="lx-brand">
          <span className="lx-brand-mark">{mark}</span>
          <span className="lx-brand-name">{companyName}<span className="lx-brand-tag">Courier management</span></span>
        </div>
        <h1 className="lx-headline">
          Every parcel
          <span className="lx-rotator" aria-label={WORDS.join(' ')}>
            <span className="lx-words" aria-hidden="true">{[...WORDS, WORDS[0]].map((w, i) => <span key={i}>{w}</span>)}</span>
          </span>
        </h1>
        <p className="lx-sub">Booking, manifests, client bills and reports in one place — built for your counter and your office.</p>
        <RouteScene />
        <ul className="lx-features">
          {FEATURES.map(([Icon, text], i) => <li key={text} style={{ '--i': i }}><Icon />{text}</li>)}
        </ul>
      </section>

      <main className="lx-panel">
        <div className={`lx-card${shake ? ' lx-shake' : ''}`} onAnimationEnd={(e) => { if (e.animationName === 'lx-shake') setShake(false); }}>
          <div className="lx-card-brand"><span className="lx-brand-mark">{mark}</span>{companyName}</div>
          <h2 className="lx-hello">{greeting()}</h2>
          <p className="lx-hint">Sign in to {companyName}</p>

          {optionsError && <Alert type="error" showIcon message="Cannot reach the server" description={errorMessage(optionsError)} />}
          {error && <Alert type="error" showIcon message={error} />}

          <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false} disabled={submitting}>
            <div className="lx-field" style={{ '--i': 0 }}>
              <Form.Item name="username" label="User ID" rules={[{ required: true, whitespace: true, message: 'Enter your user ID' }]}>
                <Input prefix={<UserOutlined />} autoComplete="username" autoFocus />
              </Form.Item>
            </div>
            <div className="lx-field" style={{ '--i': 1 }}>
              <Form.Item name="password" label="Password" rules={[{ required: true, message: 'Enter your password' }]}>
                <Input.Password prefix={<LockOutlined />} autoComplete="current-password" onKeyDown={onCaps} onKeyUp={onCaps} onBlur={() => setCapsLock(false)} />
              </Form.Item>
              {capsLock && <div className="lx-caps" role="status"><WarningOutlined /> Caps Lock is on</div>}
            </div>
            <div className={`lx-field${manyDivisions ? ' lx-row' : ''}`} style={{ '--i': 2 }}>
              <Form.Item name="divCode" label="Division" hidden={!manyDivisions} rules={[{ required: true, message: 'Select a division' }]}>
                <Select loading={isLoading} options={options?.divisions.map((d) => ({ value: d.DivCode, label: d.DivName }))} />
              </Form.Item>
              <Form.Item name="financialYear" label="Financial year" rules={[{ required: true, message: 'Select a financial year' }]}>
                <Select loading={isLoading} options={options?.financialYears.map((f) => ({ value: f.Financial_Year, label: f.Financial_Year }))} />
              </Form.Item>
            </div>
            <div className="lx-field" style={{ '--i': 3 }}>
              <button type="submit" className="lx-submit" disabled={submitting}>
                {submitting ? <><span className="lx-spinner" aria-hidden="true" /> Signing in…</> : <>Sign in <ArrowRightOutlined className="lx-arrow" /></>}
              </button>
            </div>
          </Form>
          <p className="lx-secure"><SafetyCertificateOutlined /> Admin and staff sign-in</p>
        </div>
        <p className="lx-foot">© {new Date().getFullYear()} {companyName}</p>
      </main>
    </div>
  );
}
