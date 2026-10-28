// Small shared pieces of HRM: audit log, settings, business events, employee names / managers.
import { query } from '../../../db/index.js';
import { s } from '../../../utils/values.js';

// ------------------------------------------------------------------ audit
/** keys never written to the audit log */
const SECRET = /pass|token|secret|account|ifsc|aadhaar|data$/i;
const clean = (o) => (o && typeof o === 'object'
  ? Object.fromEntries(Object.entries(o).filter(([k]) => !SECRET.test(k)).map(([k, v]) => [k, typeof v === 'object' ? clean(v) : v]))
  : o);

export async function audit(user, action, entity, entityId, details = null, { tx } = {}) {
  await query('insert into hr_audit_log(user_id, action, entity, entity_id, details) values (@u, @a, @e, @i, @d)',
    { u: s(user?.userId) || 'system', a: action, e: entity, i: s(entityId), d: details ? JSON.stringify(clean(details)).slice(0, 4000) : null }, { tx });
}

// ------------------------------------------------------------------ settings
let settingsCache = null;
export async function settings() {
  if (settingsCache && Date.now() - settingsCache.at < 30000) return settingsCache.value;
  const rows = await query('select setting_key, setting_value from hr_setting');
  const value = Object.fromEntries(rows.map((r) => [s(r.setting_key), s(r.setting_value)]));
  settingsCache = { at: Date.now(), value };
  return value;
}
export const clearSettingsCache = () => { settingsCache = null; };
export async function setting(key, fallback = '') {
  const all = await settings();
  return all[key] ?? fallback;
}

// ------------------------------------------------------------------ events (outbox: the EVENTS job runs their workflows)
export async function emitEvent(type, { entityType = null, entityId = null, payload = {}, user = null } = {}, { tx } = {}) {
  await query(
    `insert into hr_event(event_type, entity_type, entity_id, payload, created_by) values (@t, @et, @ei, @p, @u)`,
    { t: type, et: entityType, ei: s(entityId), p: JSON.stringify(payload), u: s(user?.userId) || 'system' }, { tx });
}

// ------------------------------------------------------------------ employees
/** name, manager, department, … of employees by code: Map(code → info) */
export async function employeeInfo(codes, { tx } = {}) {
  const list = [...new Set(codes.map(s).filter((c) => c && c !== 'admin'))];
  if (!list.length) return new Map();
  const params = {};
  const ins = list.map((c, i) => { params[`c${i}`] = c; return `@c${i}`; }).join(', ');
  const rows = await query(
    `select e.empcode, e.empname, e.EmailId as email, e.mobileno, e.branch, e.Department as department_code, d.DepartmentName as department,
            e.emptype as designation_code, t.emp_type_name as designation,
            coalesce(nullif(h.reporting_manager, ''), nullif(e.vc_Report_To, '')) as manager, m.empname as manager_name,
            h.work_email, isnull(h.employment_status, case when isnull(e.IsActive, 1) = 1 then 'Active' else 'Inactive' end) as status
       from employee_master e
       left join hr_employee h on h.empcode = e.empcode
       left join HeadOfficeDepartmentMaster d on d.DepartmentCode = e.Department
       left join emp_type_master t on t.emp_type_code = e.emptype
       left join employee_master m on m.empcode = coalesce(nullif(h.reporting_manager, ''), nullif(e.vc_Report_To, ''))
      where e.empcode in (${ins})`, params, { tx });
  return new Map(rows.map((r) => [s(r.empcode), {
    empcode: s(r.empcode), name: s(r.empname), email: s(r.work_email) || s(r.email), mobile: s(r.mobileno), branch: s(r.branch),
    department: s(r.department) || s(r.department_code), designation: s(r.designation) || s(r.designation_code),
    manager: s(r.manager), managerName: s(r.manager_name), status: s(r.status),
  }]));
}

export const displayName = (info, code) => (info ? `${info.name} (${info.empcode})` : s(code) === 'admin' ? 'Administrator' : s(code));
