-- Booking menu (2026-10-28, user): one "Booking" item — the page switches NONDOX / DOX itself — and the Edit / Cancel
-- items named "Booking Edit" / "Booking Cancel". The DOX item stays in the table, off (ActiveStatus 'N'). Safe to re-run.
update Sub_SubMenu set SubMenuName = 'Booking' where SubSubMenuId = 'SBK1' and SubMenuName <> 'Booking';
update Sub_SubMenu set ActiveStatus = 'N' where SubSubMenuId = 'SBK2' and ActiveStatus <> 'N';
update Sub_SubMenu set SubMenuName = 'Booking Edit' where SubSubMenuId = 'SBK8' and SubMenuName <> 'Booking Edit';
update Sub_SubMenu set SubMenuName = 'Booking Cancel' where SubSubMenuId = 'SBK9' and SubMenuName <> 'Booking Cancel';
