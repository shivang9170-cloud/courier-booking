-- Edit and Cancel (2026-10-28, courier booking copy): COURIER → Booking → Edit (Courier/Booking_Edit.aspx) and Cancel
-- (Courier/Booking_Cancel.aspx) — the booking screen for a booked AWB: the admin may change / cancel it, everyone else only
-- reads it (PUT /api/dockets/:no and POST /api/dockets/:no/cancel are admin only).
-- The menu procedure only adds what is missing; server/src/db/upgrade.js runs it at every start. Safe to re-run.

create or alter procedure usp_ApplyCourierBookingEditMenu as
begin
  set nocount on;
  declare @div varchar(200) = isnull((select top 1 division from SubMenu where SubMenuid = 'S410'), 'DIV1001,DIV1002,DIV1003');
  if not exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SBK8')
    insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('SBK8', 'M010', 'S410', 'Edit', 'Courier/Booking_Edit.aspx', 'Y', @div);
  if not exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SBK9')
    insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('SBK9', 'M010', 'S410', 'Cancel', 'Courier/Booking_Cancel.aspx', 'Y', @div);
end
GO
-- the first name of the Edit item
update Sub_SubMenu set SubMenuName = 'Edit' where SubSubMenuId = 'SBK8' and SubMenuName = 'Booking Edit';
GO
exec usp_ApplyCourierBookingEditMenu;
GO
