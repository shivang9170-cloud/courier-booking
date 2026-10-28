// The menu of every franchisee login: the same for all franchisees, set here rather than in Franchisee_Permission (there is
// no User Access Rights screen for franchisee logins). In the courier booking copy: booking NONDOX / DOX, Edit and Cancel
// (read only — only the admin changes a booking) and the consignor / consignee master. As the server-side menu rights
// (middleware/pageRights.js) read the same list, the other APIs refuse a franchisee.

/** Menu items by their menu URL (SubMenu / Sub_SubMenu.SubMenuUrl, query string included). */
export const FRANCHISEE_MENU = [
  'Courier/Booking.aspx?t=NONDOX', 'Courier/Booking.aspx?t=DOX', 'Courier/Booking_Edit.aspx', 'Courier/Booking_Cancel.aspx',
  'Master/ConsignerConsignee.aspx',
];

/** '~/Courier/Booking.aspx?t=DOX ' → 'courier/booking.aspx?t=dox' (menu URLs are matched with their query string) */
export const menuUrlKey = (url) => String(url ?? '').trim().replace(/^~?\//, '').toLowerCase();
