// Maps legacy WebForms URLs (as stored in MasterMenu / SubMenu / Sub_SubMenu)
// to React routes. The menu tables do NOT need to change during the migration:
// when you convert a page, add one line here.
//
//   legacy : path of the .aspx relative to the site root (case-insensitive)
//   query  : optional query-string values that must match (e.g. GrnEntry.aspx?x=1)
//   to     : React route
//
// Any menu URL without an entry opens /legacy?page=... ("not migrated yet").

import { REPORTS, REPORTS_HOME_PAGE } from '../../../shared/reportCatalog.js';

const legacyRoutes = [
  // ---- General masters (generic master engine) — the ones booking needs
  { legacy: 'General/State_Master.aspx', to: '/masters/state' },
  { legacy: 'General/Zone_Master.aspx', to: '/masters/zone' },
  { legacy: 'General/City_Master.aspx', to: '/masters/city' },
  { legacy: 'General/Item_master.aspx', to: '/masters/item' },
  { legacy: 'General/NewLocationMaster.aspx', to: '/masters/location' },
  { legacy: 'General/LocationMaster.aspx', to: '/masters/location' },
  { legacy: 'General/Booking_Mode_Master.aspx', to: '/masters/booking-mode' },
  { legacy: 'General/Delivery_Mode_Master.aspx', to: '/masters/delivery-mode' },
  { legacy: 'General/Charge_Code_Master.aspx', to: '/masters/charge-code' },
  { legacy: 'Master/ConsignerConsignee.aspx', to: '/masters/consignor' },

  // ---- Masters with their own screens
  { legacy: 'Master/Client_Master.aspx', to: '/masters/clients' },
  { legacy: 'Master/Employee_Master.aspx', to: '/masters/employees' },
  { legacy: 'Rate/ODA_Charge.aspx', to: '/rates/oda' },

  // ---- Courier booking (db/dev/62-courier-booking.sql) and the courier rate master (db/dev/67-courier-rates.sql)
  { legacy: 'Courier/Booking.aspx', query: { t: 'NONDOX' }, to: '/courier/booking/nondox' },
  { legacy: 'Courier/Booking.aspx', query: { t: 'DOX' }, to: '/courier/booking/dox' },
  // a booked AWB: read, or changed / cancelled by the admin (db/dev/71-courier-booking-edit-menu.sql)
  { legacy: 'Courier/Booking_Edit.aspx', to: '/courier/booking/edit' },
  { legacy: 'Courier/Booking_Cancel.aspx', to: '/courier/booking/cancel' },
  { legacy: 'Courier/Rate_Master.aspx', to: '/courier/rates' },
  // the manifest of bookings handed to a forwarder and its Forwarder Master (db/dev/70-courier-manifest.sql)
  { legacy: 'Courier/Manifest.aspx', to: '/courier/manifest' },
  { legacy: 'Master/Forwarder_Master.aspx', to: '/masters/forwarder' },

  // ---- Invoice: client bill
  { legacy: 'Invoice/Client_Bill_GST.aspx', to: '/invoice/client-bill/new' },
  { legacy: 'Invoice/Client_Bill.aspx', to: '/invoice/client-bill/new' },
  { legacy: 'Invoice/Client_Bill_Cancel.aspx', to: '/invoice/client-bill/list' },
  { legacy: 'Invoice/client_bill_ReportGST.aspx', to: '/invoice/client-bill/list' },
  { legacy: 'Invoice/client_bill_Report.aspx', to: '/invoice/client-bill/list' },
  { legacy: 'Invoice/Client_Bill_PrintGST.aspx', to: '/invoice/client-bill/list' },
  { legacy: 'Invoice/Client_Bill_Print.aspx', to: '/invoice/client-bill/list' },
  { legacy: 'Invoice/Bill_Receive.aspx', to: '/invoice/bill-receive' },

  // ---- Reports: the booking reports of the catalogue (shared/reportCatalog.js) + the All Reports page
  { legacy: REPORTS_HOME_PAGE, to: '/reports' },
  ...REPORTS.flatMap((r) => [r.page, ...(r.aliases ?? [])].map((legacy) => ({ legacy, to: `/reports/${r.key}` }))),

  // ---- Users
  { legacy: 'User/Change_Password.aspx', to: '/account/change-password' },
  { legacy: 'User/Franchisee_Change_Password.aspx', to: '/account/change-password' },
];

function parse(url) {
  const clean = String(url || '').trim().replace(/^~?\/*/, '').replace(/\\/g, '/');
  const [path, qs = ''] = clean.split('?');
  return { path: path.toLowerCase(), params: new URLSearchParams(qs) };
}

const index = legacyRoutes.map((r) => ({ ...r, key: parse(r.legacy).path }));

/** Resolve a legacy menu URL to a React path, or null when the URL is empty/"#". */
export function resolveLegacyUrl(url) {
  if (!url || url === '#') return null;
  const { path, params } = parse(url);
  const hit = index.find((r) => r.key === path && Object.entries(r.query || {}).every(([k, v]) => params.get(k) === v));
  if (hit) return hit.to;
  return `/legacy?page=${encodeURIComponent(url)}`;
}
