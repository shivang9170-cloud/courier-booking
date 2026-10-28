-- Courier operation menu (2026-10-26). A COURIER menu (Menuid M010, shown before OPERATION: menu.service.js ORDER_MAIN)
-- holds the courier screens in the order of the work (items sort by their id within a group):
--   Booking   Booking NONDOX / DOX (moved here from OPERATION → Docket), Pickup Entry, Pickup View / Cancel,
--             Booking Excel Upload, Booking Cancel
--   Hub Ops   Inscan, Manifest Entry, Manifest View / Cancel, Challan Entry, Challan View / Cancel, Bagging,
--             Outscan (DPS), CD Inscan, Debagging
--   Delivery  DRS Entry, DRS View / Cancel, Delivery Status Entry, Delivery Status View / Cancel (the old pages, on
--             the arrivals CD Inscan makes); the new scan DRS / Delivery Update / RTO / COD screens are off for now
-- Pickup / manifest / challan / excel upload / cancel keep their old addresses (Operation/*.aspx), so their page rights and API
-- guards (middleware/pageRights.js) stay as they were; the OPERATION menu itself is switched off.
-- Pages: client/src/pages/courier/*; addresses: client/src/routes/legacyRoutes.js (Courier/*.aspx). The menu is made by
-- usp_ApplyCourierOpsMenu, run here and at every API start (it only adds what is missing).
--
-- The transport (TMS) screens a courier does not use are taken off the menu — ActiveStatus 'N', nothing deleted, the
-- pages stay; set 'Y' to bring one back. Done once (this file), so an item switched back on stays on.
create or alter procedure usp_ApplyCourierOpsMenu as
begin
  set nocount on;
  declare @div varchar(200) = isnull((select top 1 division from SubMenu where SubMenuid = 'S010'), 'DIV1001,DIV1002,DIV1003');
  if not exists (select 1 from MasterMenu where Menuid = 'M010')
    insert into MasterMenu(Menuid, MenuName, MenuUrl, ActiveStatus) values ('M010', 'COURIER', '#', 'Y');

  declare @subs table (id varchar(10), name varchar(100));
  insert @subs values ('S410', 'Booking'), ('S411', 'Hub Ops'), ('S412', 'Delivery');
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select 'M010', s.id, s.name, '#', 'Y', @div from @subs s where not exists (select 1 from SubMenu x where x.SubMenuid = s.id);

  -- the booking screens live under COURIER → Booking
  update Sub_SubMenu set Menuid = 'M010', SubMenuid = 'S410' where SubSubMenuId in ('SBK1', 'SBK2') and SubMenuid <> 'S410';

  declare @items table (id varchar(10), sub varchar(10), name varchar(100), url varchar(300));
  insert @items values
    ('SBK3', 'S410', 'Pickup Entry',              'Operation/pickup_entry.aspx'),
    ('SBK4', 'S410', 'Pickup View / Cancel',      'Operation/Pickup_Entry_Cancel.aspx'),
    ('SBK5', 'S410', 'Booking Excel Upload',      'Operation/Docket_Excel_Upload.aspx'),
    ('SBK6', 'S410', 'Booking Cancel',            'Operation/GrnEntry.aspx?x=2'),
    ('SCO1', 'S411', 'Inscan',                    'Courier/Inscan.aspx'),
    ('SCO11', 'S411', 'Manifest Entry',           'Operation/menifest.aspx'),
    ('SCO12', 'S411', 'Manifest View / Cancel',   'Operation/manifest_Cancel.aspx'),
    ('SCO13', 'S411', 'Challan Entry',            'Operation/dispatchentry_fleet.aspx'),
    ('SCO14', 'S411', 'Challan View / Cancel',    'Operation/dispatchentry_fleet_Cancel.aspx'),
    ('SCO2', 'S411', 'Bagging',                   'Courier/Bagging.aspx'),
    ('SCO3', 'S411', 'Outscan (DPS)',             'Courier/Outscan.aspx'),
    ('SCO4', 'S411', 'CD Inscan',                 'Courier/CD_Inscan.aspx'),
    ('SCO5', 'S411', 'Debagging',                 'Courier/Debagging.aspx'),
    ('SCO6', 'S412', 'DRS',                       'Courier/DRS.aspx'),
    ('SCO61', 'S412', 'DRS Entry',                'Operation/Drs_Entry.aspx'),
    ('SCO62', 'S412', 'DRS View / Cancel',        'Operation/Drs_Entry_Cancel.aspx'),
    ('SCO7', 'S412', 'Delivery Update (POD/NDR)', 'Courier/Delivery.aspx'),
    ('SCO71', 'S412', 'Delivery Status Entry',    'Operation/deliverystatusentry.aspx'),
    ('SCO72', 'S412', 'Delivery Status View / Cancel', 'Operation/deliverystatusentry_Cancel.aspx'),
    ('SCO8', 'S412', 'RTO',                       'Courier/RTO.aspx'),
    ('SCO9', 'S412', 'COD Remittance',            'Courier/COD.aspx');
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M010', i.sub, i.name, i.url, 'Y', @div from @items i
   where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id or (x.Menuid = 'M010' and x.SubMenuUrl = i.url));
end
GO

exec usp_ApplyCourierOpsMenu;
GO

-- transport screens off the menu (once). The whole OPERATION menu goes (user, 2026-10-26); what a courier still needs
-- from it is under COURIER now. Its Tracking is the header's "Track docket no." box; POD dispatch / courier to HO /
-- receive go with it.
update MasterMenu set ActiveStatus = 'N' where Menuid = 'M002';
update Sub_SubMenu set ActiveStatus = 'N' where SubSubMenuId in (
  'SS00', 'SS03', 'SS04', 'SS05', -- Docket Excel Upload, Docket Cancel, Pickup Entry / View → COURIER → Booking (SBK3–SBK6)
  'SS01', 'SS02',                 -- Docket Entry / View-Modify  → Booking NONDOX / DOX
  'SS06', 'SS07',                 -- Manifest                    → COURIER → Hub Ops (SCO11 / SCO12)
  'SS08', 'SS09',                 -- Challan                     → COURIER → Hub Ops (SCO13 / SCO14)
  'SS10', 'SS11',                 -- DRS (old)                   → COURIER → DRS
  'SS12', 'SS13',                 -- Delivery Status (old)       → Delivery Update
  'SS20', 'SS21', 'SS22',         -- Loading Sheet
  'SR202', 'SR204', 'SR205', 'SR206', 'SR407',   -- loading sheet / truck loading / truck hire / arrival registers, challan profit
  'SR501', 'SR504', 'SR505',                      -- truck hire outstanding / BTH / TDS
  'SCO1', 'SCO2',                 -- the new Inscan / Bagging screens: off until the user decides (2026-10-26)
  'SCO5',                         -- Debagging: an option of CD Inscan now
  'SCO6', 'SCO7', 'SCO8', 'SCO9'); -- new scan DRS / Delivery Update / RTO / COD: no API yet — the old DRS / Delivery pages instead
update SubMenu set ActiveStatus = 'N' where SubMenuid in (
  'S014', 'S015', 'S017', 'S018', 'S059',        -- the OPERATION groups left empty: Manifest, Challan, DRS, Delivery Status, Loading Sheet
  'S012', 'S016',                 -- Arrival Entry / View        → CD Inscan + Debagging
  'S049', 'S053', 'S054',         -- Gate Pass Shipper, Freight THC Margin Approval, Vendor And Vehicle
  'S069',                         -- Octroi Bill
  'S028', 'S029', 'S056', 'S118', -- vendor road / air / train rates, market (temporary) vendor
  'S103', 'S104', 'S105', 'S106', 'S114');       -- container / freight type, vehicle name / maker, train, distance masters
GO
