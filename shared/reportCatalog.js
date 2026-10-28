// The report catalogue — one list for the whole app (courier booking copy: the courier reports only):
//   server  modules/reports/defs/*.js define each report (filters, columns, SQL) under the same key
//   client  the Reports page lists them by category; legacyRoutes sends each menu link (page) to /reports/<key>
//   menu    db/dev/51-reports.sql makes the REPORT menu from the same pages (a category = a sub menu, a report = an item)
// page: the menu item's URL — the legacy page where the old app had one, so old menu rows and permissions keep working;
// aliases: other old pages that were the same report (their menu links open it too).

export const REPORT_CATEGORIES = [
  // the courier menu items: db/dev/72-courier-report-menus.sql
  { key: 'courier', title: 'Courier', menu: 'S207', description: 'Cash / Credit bookings, forwarders and manifests' },
];

export const REPORTS = [
  // ------------------------------------------------------------------ courier
  { key: 'courier-booking-register', category: 'courier', title: 'Booking Register (Cash / Credit)', page: 'Report/Courier_Booking_Register.aspx',
    description: 'Every courier booking with Cash / Credit, On Client, weight, charges and its manifest' },
  { key: 'courier-cash-credit', category: 'courier', title: 'Cash / Credit Summary', page: 'Report/Courier_Cash_Credit_Summary.aspx',
    description: 'Cash and Credit bookings and amounts by sale type, client, destination, mode, forwarder, day or month' },
  { key: 'forwarder-summary', category: 'courier', title: 'Forwarder-wise Summary', page: 'Report/Forwarder_Summary.aspx',
    description: 'For each forwarder: manifests, AWBs, pieces, weight and the Cash / Credit amounts handed over' },
  { key: 'manifest-register', category: 'courier', title: 'Manifest Register', page: 'Report/Manifest_Register.aspx',
    description: 'Every AWB on the manifests of the period with its forwarder, branch, mode and booking' },
];

/** The hub page of all reports (menu item REPORT → All Reports). */
export const REPORTS_HOME_PAGE = 'Report/All_Reports.aspx';
