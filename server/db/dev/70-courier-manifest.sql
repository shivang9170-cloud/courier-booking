-- Courier manifest (2026-10-28, courier booking copy): the Forward bookings (courier_booking.via = 'FORWARD') handed to a
-- forwarder, on one screen — COURIER → Booking → Manifest (Courier/Manifest.aspx, server/src/modules/courier/manifest.*).
--   courier_forwarder      the Forwarder Master (MASTER → Forwarder Master, a simple master: masters/definitions.js)
--   courier_manifest       manifest no. (1, 2, 3 …), date, forwarder, destination branch, the forwarder's mode
--   courier_manifest_item  its AWBs: booked pieces / weight and the pieces / weight dispatched; an AWB is on one manifest only
-- Safe to re-run.

if object_id('courier_forwarder', 'U') is null
create table courier_forwarder (
  code            varchar(20)    not null primary key,
  name            varchar(150)   not null,
  contact_person  varchar(100)   null,
  mobile          varchar(15)    null,
  address         varchar(500)   null,
  gstin           varchar(20)    null,
  status          varchar(10)    not null default 'Active'
);
GO

if object_id('courier_manifest', 'U') is null
create table courier_manifest (
  manifest_no     int            not null primary key,
  manifest_date   date           not null,
  forwarder_code  varchar(20)    not null,
  branch_code     varchar(20)    null,          -- where the goods go
  mode_code       varchar(20)    null,          -- how the forwarder carries them (booking_mode)
  div_code        varchar(20)    null,
  created_by      varchar(50)    null,
  created_on      datetime       not null default getdate(),
  updated_by      varchar(50)    null,
  updated_on      datetime       null
);
GO

if object_id('courier_manifest_item', 'U') is null
create table courier_manifest_item (
  id              int identity   primary key,
  manifest_no     int            not null,
  sn              int            not null default 0,
  docket_no       varchar(50)    not null,
  pcs             int            not null default 0,
  disp_pcs        int            not null default 0,
  weight          decimal(18, 3) not null default 0,
  disp_weight     decimal(18, 3) not null default 0,
  sale_type       varchar(10)    null
);
GO
-- the same AWB never twice: on one manifest only
if not exists (select 1 from sys.indexes where name = 'UX_courier_manifest_item_docket')
  create unique index UX_courier_manifest_item_docket on courier_manifest_item(docket_no);
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_manifest_item_manifest')
  create index IX_courier_manifest_item_manifest on courier_manifest_item(manifest_no, sn);
GO

-- menus: COURIER → Booking → Manifest, MASTER → Forwarder Master (only added when missing; server/src/db/upgrade.js runs it)
create or alter procedure usp_ApplyCourierManifestMenu as
begin
  set nocount on;
  declare @div varchar(200) = isnull((select top 1 division from SubMenu where SubMenuid = 'S410'), 'DIV1001,DIV1002,DIV1003');
  if not exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SBK7')
    insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('SBK7', 'M010', 'S410', 'Manifest', 'Courier/Manifest.aspx', 'Y', @div);
  if not exists (select 1 from SubMenu where SubMenuid = 'S140')
    insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('M008', 'S140', 'Forwarder Master', 'Master/Forwarder_Master.aspx', 'Y', @div);
end
GO
exec usp_ApplyCourierManifestMenu;
GO
