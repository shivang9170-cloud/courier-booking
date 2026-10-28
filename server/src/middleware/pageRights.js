// Menu rights on the server. User Access Rights (Employee_Permission / Franchisee_Permission) give an employee menu
// items; until now only the screen hid the others, so anybody logged in could open any module by typing its address
// or calling its API. Each module's API now answers only to the admin and to those given at least one of the menu
// items (legacy page URLs, as in client/src/routes/legacyRoutes.js) whose screens use it. A customer (client) login
// reaches none of them. Masters, reports, HRM, users and the company master keep their own, finer checks.
import { query } from '../db/index.js';
import { forbidden } from './errors.js';
import { requireAuth } from './auth.js';
import { FRANCHISEE_MENU } from '../modules/menu/franchiseeMenu.js';

/** API module → the menu items (legacy pages) whose screens call it (courier booking copy: only what it has). */
export const MODULE_PAGES = {
  'bill-receipts': ['Invoice/Bill_Receive.aspx'],
  'client-bills': ['Invoice/Client_Bill_GST.aspx', 'Invoice/Client_Bill.aspx', 'Invoice/client_topay_paid_bill.aspx', 'Invoice/Client_Bill_Cancel.aspx', 'Invoice/client_bill_ReportGST.aspx', 'Invoice/client_bill_Report.aspx', 'Invoice/Client_Bill_PrintGST.aspx', 'Invoice/Client_Bill_Print.aspx', 'Invoice/Client_Bill_Summation.aspx', 'Invoice/Client_Bill_Summation_old.aspx', 'Invoice/Bill_Finalized.aspx', 'Invoice/Bill_Finalized_Cancel.aspx', 'Invoice/Client_billFinalise_view.aspx', 'Invoice/PaidAndTopayBill_Finalized.aspx'],
  'clients': ['Master/Client_Master.aspx'],
  'courier': ['Courier/Booking.aspx', 'Courier/Booking_Edit.aspx', 'Courier/Booking_Cancel.aspx', 'Courier/Manifest.aspx'],
  'courier-rates': ['Courier/Rate_Master.aspx'],
  'dockets': ['Courier/Booking.aspx', 'Courier/Booking_Edit.aspx', 'Courier/Booking_Cancel.aspx'],
  'employees': ['Master/Employee_Master.aspx'],
  'oda-charges': ['Rate/ODA_Charge.aspx'],
};

const LABELS = {
  'bill-receipts': 'Bill Receive', 'client-bills': 'Client Bills', clients: 'the Client Master',
  courier: 'Courier Booking / Manifest', 'courier-rates': 'the Courier Rate Master', dockets: 'Docket Entry', employees: 'the Employee Master',
  'oda-charges': 'ODA Charges',
};

/** a menu URL without query string, leading ~/ or /, in lower case ('~/Operation/GrnEntry.aspx?x=1' → 'operation/grnentry.aspx') */
export const pageKey = (url) => String(url ?? '').trim().replace(/^~?\//, '').split('?')[0].toLowerCase();

const PERMISSION_TABLE = { employee: 'Employee_Permission', franchisee: 'Franchisee_Permission' };
const cache = new Map();   // "role:user" → { at, pages } — rights change rarely; 30 s keeps a busy screen cheap
const TTL = 30000;
export const clearPageRightsCache = () => cache.clear();
// every franchisee has the same fixed menu (modules/menu/franchiseeMenu.js), not its Franchisee_Permission rows
const FRANCHISEE_PAGES = new Set(FRANCHISEE_MENU.map(pageKey));

/** the menu pages (keys) a login was given: sub menus and sub-sub menu items */
export async function grantedPages(user) {
  if (user?.role === 'franchisee') return FRANCHISEE_PAGES;
  const table = PERMISSION_TABLE[user?.role];
  if (!table) return new Set();
  const key = `${user.role}:${user.userId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.pages;
  const rows = await query(
    `select s.SubMenuUrl as url from ${table} p join SubMenu s on s.SubMenuid = p.Sub_Menuid
      where p.Employeeid = @u and isnull(p.ActiveStatus, 'Y') = 'Y' and isnull(s.ActiveStatus, 'Y') = 'Y'
     union
     select ss.SubMenuUrl from ${table} p join Sub_SubMenu ss on ss.SubSubMenuId = p.Sub_SubMenuid
      where p.Employeeid = @u and isnull(p.ActiveStatus, 'Y') = 'Y' and isnull(ss.ActiveStatus, 'Y') = 'Y'`, { u: String(user.userId) });
  const pages = new Set(rows.map((r) => pageKey(r.url)).filter(Boolean));
  cache.set(key, { at: Date.now(), pages });
  return pages;
}

/** may this login use the module (any of its pages)? */
export async function hasModule(user, module, extraPages = []) {
  if (user?.role === 'admin') return true;
  if (!PERMISSION_TABLE[user?.role]) return false;
  const pages = await grantedPages(user);
  return [...(MODULE_PAGES[module] ?? []), ...extraPages].some((p) => pages.has(pageKey(p)));
}

/**
 * Guard for app.use('/api/<module>', guardModule('<module>'), router): logs in (requireAuth) and checks the menu right.
 * options.open(req) → true lets a request through without the menu right (e.g. tracking a docket, a shared lookup);
 * options.extra(req) → more pages that also allow this request.
 */
export function guardModule(module, { open = null, extra = null } = {}) {
  if (!MODULE_PAGES[module]) throw new Error(`guardModule: unknown module ${module}`);
  return (req, res, next) => requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (open?.(req)) return next();
    hasModule(req.user, module, extra?.(req) ?? [])
      .then((ok) => next(ok ? undefined : forbidden(`You do not have access to ${LABELS[module] ?? module}`)))
      .catch(next);
  });
}
