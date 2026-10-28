// Reports — the replacement for the Crystal Reports (.rpt) + Report_Viewer pages. The API returns rows + column metadata as
// JSON; the React report page draws KPI cards, a chart and the table with totals and exports it (Excel, PDF, CSV, print).
//
// Each report is a server-side definition (defs/*.js) under a key of the catalogue (shared/reportCatalog.js):
//   filters  [{ name, label, type: date | select | branch | client | vendor | mode | forwarder | destCity | number | text, required, options,
//              default }]  — branch / client / vendor / mode lists are filled in here, for this user
//   columns  [{ key, title, type: text | docket | date | number | weight | money | percent, total: 'sum' | 'avg' }]
//   kpis     [{ title, key, agg: count | sum | avg | max | countDistinct | ratio (num / den), type }]  cards over the table
//   chart    { type: bar | hbar | line | donut, x, series: [{ key, label }], aggregate, stacked, top }
//   client   true: a client login may open it (rows limited to his own dockets / bills)
//   run(f, ctx, user) → rows, or { rows, columns } when the columns depend on the filters (e.g. "group by")
// SQL text is constant; every value a user chooses is a parameter.
//
// Who may open a report: admin every report; an employee the reports whose REPORT menu item (catalogue page,
// db/dev/51-reports.sql) he has the access right to; a client the reports marked client; a franchisee none (its fixed
// menu, modules/menu/franchiseeMenu.js, has no reports).
import { query } from '../../db/index.js';
import { badRequest, forbidden, notFound } from '../../middleware/errors.js';
import { s } from '../../utils/values.js';
import { REPORT_CATEGORIES, REPORTS } from '../../../../shared/reportCatalog.js';
import { context, seesAllBranches } from './helpers.js';
import courier from './defs/courier.js';

export const MAX_ROWS = 10000;
const MAX_DAYS = 366;

const defs = Object.fromEntries(courier.map((d) => [d.key, d]));   // courier booking copy: the courier reports only
const reports = REPORTS.map((c) => {
  const d = defs[c.key];
  if (!d) throw new Error(`Report ${c.key} is in the catalogue but has no definition`);
  return { ...c, ...d };
});
const byKey = Object.fromEntries(reports.map((r) => [r.key, r]));

// ------------------------------------------------------------------ access

const PERMISSION_TABLE = { employee: 'Employee_Permission' };

/** Lower-case menu URLs of the REPORT menu items (sub menus and their items) this user has the access right to. */
async function permittedPages(user) {
  const table = PERMISSION_TABLE[user.role];
  if (!table) return new Set();
  const rows = await query(
    `select lower(ltrim(rtrim(s.SubMenuUrl))) as url from ${table} p join SubMenu s on s.SubMenuid = p.Sub_Menuid
      where p.Employeeid = @u and isnull(p.ActiveStatus, 'Y') = 'Y' and p.Sub_SubMenuid is null and s.ActiveStatus = 'Y'
     union
     select lower(ltrim(rtrim(ss.SubMenuUrl))) from ${table} p join Sub_SubMenu ss on ss.SubSubMenuId = p.Sub_SubMenuid
      where p.Employeeid = @u and isnull(p.ActiveStatus, 'Y') = 'Y' and ss.ActiveStatus = 'Y'`, { u: user.userId });
  return new Set(rows.map((r) => s(r.url)));
}

function allowed(r, user, pages) {
  if (user.role === 'admin') return true;
  if (user.role === 'client') return Boolean(r.client);
  return pages.has(r.page.toLowerCase());
}

async function getReport(key, user) {
  const r = byKey[key];
  if (!r) throw notFound(`Unknown report "${key}"`);
  if (!allowed(r, user, await permittedPages(user))) throw forbidden(`You do not have access to the ${r.title} report`);
  return r;
}

/** The reports this user may open, with the categories (Reports page). */
export async function listReports(user) {
  const pages = await permittedPages(user);
  const list = reports.filter((r) => allowed(r, user, pages))
    .map(({ key, title, category, description, page }) => ({ key, title, category, description, legacyPage: page }));
  return { categories: REPORT_CATEGORIES.filter((c) => list.some((r) => r.category === c.key)), reports: list };
}

// ------------------------------------------------------------------ filters

const label = (code, name) => (s(name) ? `${s(name)} : ${s(code)}` : s(code));

async function filterOptions(type, user) {
  const div = s(user.divCode);
  if (type === 'branch') {
    if (!seesAllBranches(user)) {
      return [{ value: user.currentBranch.code, label: label(user.currentBranch.code, user.currentBranch.name) }];
    }
    const rows = await query("select branch_code, branch_name from branch_master where isnull(status, 'Active') = 'Active' order by branch_name");
    return [{ value: '', label: 'All branches' }, ...rows.map((r) => ({ value: s(r.branch_code), label: label(r.branch_code, r.branch_name) }))];
  }
  if (type === 'client') {
    const rows = await query(
      `select client_code, isnull(nullif(company_name, ''), client_name) as name from client_Master
        where isnull(nullif(DivCode, ''), @d) = @d order by name`, { d: div });
    return [{ value: '', label: 'All clients' }, ...rows.map((r) => ({ value: s(r.client_code), label: label(r.client_code, r.name) }))];
  }
  // courier: the Forwarder Master, and the cities manifests go to
  if (type === 'forwarder') {
    const rows = await query('select code, name from courier_forwarder order by name');
    return [{ value: '', label: 'All forwarders' }, ...rows.map((r) => ({ value: s(r.code), label: label(r.code, r.name) }))];
  }
  if (type === 'destCity') {
    const rows = await query(
      `select distinct m.dest_city, isnull(c.city_name, m.dest_city) as city_name from courier_manifest m
        left join city_master c on c.city_code = m.dest_city where isnull(m.dest_city, '') <> '' order by 2`);
    return [{ value: '', label: 'All destinations' }, ...rows.map((r) => ({ value: s(r.dest_city), label: s(r.city_name) }))];
  }
  if (type === 'mode') {
    const rows = await query('select mode_code, mode_name from booking_mode order by mode_name');
    return [{ value: '', label: 'All modes' }, ...rows.map((r) => ({ value: s(r.mode_code), label: s(r.mode_name) }))];
  }
  return undefined;
}

const optionValues = (opts) => (opts ?? []).map((o) => (typeof o === 'object' ? o.value : o));

/** The filters as the screen draws them: lists filled in; a client login does not choose the client. */
async function screenFilters(r, user) {
  const list = r.filters.filter((f) => !(f.type === 'client' && user.role === 'client'));
  return Promise.all(list.map(async (f) => {
    const options = await filterOptions(f.type, user);
    if (f.type === 'branch' && !seesAllBranches(user)) return { ...f, options, default: user.currentBranch.code, locked: true };
    return options ? { ...f, options } : f;
  }));
}

export async function describe(key, user) {
  const r = await getReport(key, user);
  const { title, category, description, columns, kpis = [], chart = null, page } = r;
  return { key, title, category, description, legacyPage: page, columns, kpis, chart, filters: await screenFilters(r, user) };
}

const CODE = /^[A-Za-z0-9 _.\-/&:]{0,60}$/;
/** a real calendar date: 2026-13-45 has the shape but would reach SQL Server and fail there */
const realDate = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

function readFilters(r, raw, user) {
  const f = {};
  for (const flt of r.filters) {
    let v = String(raw[flt.name] ?? flt.default ?? '').trim();
    if (flt.required && !v) throw badRequest(`${flt.label} is required`);
    if (flt.type === 'date' && v && !realDate(v)) throw badRequest(`${flt.label}: enter a valid date (YYYY-MM-DD)`);
    if (flt.type === 'select' && v && !optionValues(flt.options).includes(v)) throw badRequest(`${flt.label} is invalid`);
    if (['branch', 'client', 'vendor', 'mode', 'forwarder', 'destCity', 'text'].includes(flt.type) && !CODE.test(v)) throw badRequest(`${flt.label} is invalid`);
    if (flt.type === 'number') {
      if (v === '') v = String(flt.default ?? '');
      const num = Number(v);
      if (v !== '' && (!Number.isFinite(num) || (flt.min != null && num < flt.min) || (flt.max != null && num > flt.max))) {
        throw badRequest(`${flt.label} must be a number${flt.min != null ? ` from ${flt.min}` : ''}${flt.max != null ? ` to ${flt.max}` : ''}`);
      }
    }
    f[flt.name] = v;
  }
  if (f.from && f.to) {
    if (f.from > f.to) throw badRequest('From date must be before To date');
    if ((new Date(f.to) - new Date(f.from)) / 86400000 > MAX_DAYS) throw badRequest('Please choose a range of one year or less');
  }
  if (user.role === 'client') f.client = s(user.userId);
  return f;
}

// ------------------------------------------------------------------ run

/** The branch the report was run for, in words (report heading). */
async function scopeText(f, user) {
  const branch = seesAllBranches(user) ? s(f.branch) : s(user.currentBranch.code);
  if (!branch) return 'All branches';
  const [b] = await query('select branch_name from branch_master where branch_code = @b', { b: branch });
  return `Branch: ${label(branch, b?.branch_name)}`;
}

export async function runReport(key, raw, user) {
  const r = await getReport(key, user);
  const f = readFilters(r, raw, user);
  const ctx = context(user, f);
  const out = await r.run(f, ctx, user);
  const rows = Array.isArray(out) ? out : out.rows;
  const columns = Array.isArray(out) ? r.columns : out.columns ?? r.columns;
  return {
    key, title: r.title, category: r.category, columns, kpis: r.kpis ?? [], chart: r.chart ?? null,
    filtersApplied: f, scope: await scopeText(f, user), generatedAt: new Date().toISOString(),
    rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS,
  };
}

/** Every report key (tests). */
export const reportKeys = () => reports.map((r) => r.key);
