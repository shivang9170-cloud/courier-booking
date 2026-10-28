// Who may do what in HRM. The application administrator is Super Admin. An employee login always has the EMPLOYEE role
// (self service) plus the HR roles given to him (hr_user_role). Rights are per module and action (hr_role_permission:
// view, create, edit, approve, export, delete). Whose records a user sees: everybody with an HR-wide role, his team
// (direct and indirect reports) as Department Manager / Team Leader, otherwise only himself.
import { query } from '../../../db/index.js';
import { forbidden } from '../../../middleware/errors.js';
import { s } from '../../../utils/values.js';

export const MODULES = {
  dashboard: 'HR dashboard', employees: 'employees', employee_sensitive: 'salary, bank and ID details', documents: 'employee documents',
  recruitment: 'recruitment', onboarding: 'onboarding', attendance: 'attendance', leave: 'leave', payroll: 'payroll',
  performance: 'performance', training: 'training', assets: 'assets', exit: 'employee exit', approvals: 'approvals',
  workflows: 'workflows and automation', notifications: 'notification templates', reports: 'HR reports', settings: 'HR settings',
  roles: 'HR roles and rights', audit: 'the audit log',
};
export const ACTIONS = ['view', 'create', 'edit', 'approve', 'export', 'delete'];
/** roles whose rights cover every employee (the others only their team) */
const COMPANY_WIDE = new Set(['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR_MANAGER', 'HR_EXECUTIVE', 'RECRUITER', 'PAYROLL_MANAGER', 'AUDITOR']);
const TEAM_ROLES = new Set(['DEPT_MANAGER', 'TEAM_LEADER']);

const cache = new Map();   // "role:user" → { at, value } — rights change rarely; 30 s keeps a request burst cheap
const TTL = 30000;

/** { isAdmin, empcode, roles, rights: Map(module → { view, create, … }) } of a logged-in user */
export async function hrAccess(user) {
  const key = `${user?.role}:${user?.userId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  let value;
  if (user?.role === 'admin') value = { isAdmin: true, empcode: null, userId: 'admin', roles: ['SUPER_ADMIN'], rights: new Map() };
  else if (user?.role !== 'employee') value = { isAdmin: false, empcode: null, userId: s(user?.userId), roles: [], rights: new Map() };
  else {
    const empcode = s(user.userId);
    const roles = (await query('select role_code from hr_user_role where empcode = @e', { e: empcode })).map((r) => s(r.role_code));
    const rows = roles.length ? await query(
      `select p.module, max(cast(p.can_view as int)) as v, max(cast(p.can_create as int)) as c, max(cast(p.can_edit as int)) as e,
              max(cast(p.can_approve as int)) as a, max(cast(p.can_export as int)) as x, max(cast(p.can_delete as int)) as d
         from hr_role_permission p join hr_user_role u on u.role_code = p.role_code where u.empcode = @e group by p.module`, { e: empcode }) : [];
    const rights = new Map(rows.map((r) => [s(r.module), { view: !!r.v, create: !!r.c, edit: !!r.e, approve: !!r.a, export: !!r.x, delete: !!r.d }]));
    if (roles.includes('SUPER_ADMIN')) value = { isAdmin: true, empcode, userId: empcode, roles: ['EMPLOYEE', ...roles], rights };
    else value = { isAdmin: false, empcode, userId: empcode, roles: ['EMPLOYEE', ...roles], rights };
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

export const clearAccessCache = () => cache.clear();

export const can = (acc, module, action = 'view') => acc.isAdmin || Boolean(acc.rights.get(module)?.[action]);

/** throws 403 unless the user has the right; returns his access */
export async function assertCan(user, module, action = 'view') {
  const acc = await hrAccess(user);
  if (!can(acc, module, action)) throw forbidden(`You do not have the right to ${action} ${MODULES[module] ?? module}`);
  return acc;
}

/** an employee login (self service) — clients / franchisees have no HR records */
export async function assertEmployee(user) {
  const acc = await hrAccess(user);
  if (!acc.isAdmin && !acc.empcode) throw forbidden('Only employees use HRM');
  return acc;
}

/** direct and indirect reports of a manager (10 levels at most, so a wrong manager loop cannot run away) */
export async function teamOf(empcode) {
  if (!empcode) return [];
  const rows = await query(
    `with t as (
       select e.empcode, 1 as lvl from employee_master e left join hr_employee h on h.empcode = e.empcode
        where coalesce(nullif(h.reporting_manager, ''), nullif(e.vc_Report_To, '')) = @m
       union all
       select e.empcode, t.lvl + 1 from employee_master e left join hr_employee h on h.empcode = e.empcode
         join t on coalesce(nullif(h.reporting_manager, ''), nullif(e.vc_Report_To, '')) = t.empcode
        where t.lvl < 10 and e.empcode <> @m)
     select distinct empcode from t`, { m: empcode });
  return rows.map((r) => s(r.empcode));
}

/**
 * Whose records of a module the user sees: { all: true } for admin and HR-wide roles with the view right;
 * otherwise { all: false, codes: [self, …team] } (team only for Department Manager / Team Leader with the view right).
 */
export async function scopeOf(user, module) {
  const acc = await hrAccess(user);
  if (acc.isAdmin) return { all: true, acc };
  const viewer = can(acc, module, 'view');
  if (viewer && acc.roles.some((r) => COMPANY_WIDE.has(r))) return { all: true, acc };
  const codes = acc.empcode ? [acc.empcode] : [];
  if (viewer && acc.roles.some((r) => TEAM_ROLES.has(r))) codes.push(...await teamOf(acc.empcode));
  return { all: false, codes: [...new Set(codes)], acc };
}

/** SQL "col in (…)" for a scope, as parameters; '1 = 1' when the user sees everybody */
export function scopeSql(scope, col, params, name = 'sc') {
  if (scope.all) return '1 = 1';
  if (!scope.codes.length) return '1 = 0';
  return `${col} in (${scope.codes.map((c, i) => { params[`${name}${i}`] = c; return `@${name}${i}`; }).join(', ')})`;
}

/** may the user see this employee's records in the module? */
export async function assertSees(user, module, empcode) {
  const scope = await scopeOf(user, module);
  if (!scope.all && !scope.codes.includes(s(empcode))) throw forbidden('You cannot see this employee');
  return scope;
}

/** employee codes holding a role ('admin' stands for the administrator when nobody has the role yet) */
export async function holdersOf(role) {
  const rows = await query(
    `select u.empcode from hr_user_role u join employee_master e on e.empcode = u.empcode
      where u.role_code = @r and isnull(e.IsActive, 1) = 1`, { r: role });
  const codes = rows.map((r) => s(r.empcode));
  return codes.length ? codes : ['admin'];
}
