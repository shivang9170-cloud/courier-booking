-- Courier reports (2026-10-28, courier booking copy): REPORT → Courier Reports, one item per report of the catalogue's
-- 'courier' category (shared/reportCatalog.js): an employee opens a report when he has the right to its item.
-- The menu procedure only adds what is missing; server/src/db/upgrade.js runs it at every start. Safe to re-run.

create or alter procedure usp_ApplyCourierReportMenus as
begin
  set nocount on;
  if not exists (select 1 from MasterMenu where Menuid = 'M003') return;
  declare @div varchar(200) = isnull((select top 1 division from SubMenu where SubMenuid = 'S201'), 'DIV1001,DIV1002,DIV1003');
  if not exists (select 1 from SubMenu where SubMenuid = 'S207')
    insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division) values ('M003', 'S207', 'Courier Reports', '#', 'Y', @div);
  declare @items table (id varchar(10) primary key, name varchar(100), url varchar(200));
  insert into @items values
    ('SR701', 'Booking Register (Cash / Credit)', 'Report/Courier_Booking_Register.aspx'),
    ('SR702', 'Cash / Credit Summary', 'Report/Courier_Cash_Credit_Summary.aspx'),
    ('SR703', 'Forwarder-wise Summary', 'Report/Forwarder_Summary.aspx'),
    ('SR704', 'Manifest Register', 'Report/Manifest_Register.aspx');
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M003', 'S207', i.name, i.url, 'Y', @div from @items i
   where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id);
end
GO
exec usp_ApplyCourierReportMenus;
GO
