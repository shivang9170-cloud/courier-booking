-- Courier Outscan / Dispatch (DPS) (2026-10-26). The bags made on the manifest (tblManifestBag: master bag / bag / packet)
-- and the AWBs manifested loose are scanned onto the vehicle, coloader or flight leaving the branch. One DPS = one
-- connection (C coloader / V own vehicle / A air), one destination hub; it opens with its first scan and is closed (then
-- printed) when the loading is done. API: server/src/modules/courier/outscan.service.js; page: Courier/Outscan.aspx.
--   courier_dps        the dispatch: connection, vehicle / coloader / flight, CD no., seal, OPEN → CLOSED; an own vehicle
--                      may name its challan (the truck comes from it, only that challan's manifests may go on)
--   courier_dps_item   what went on it: a top-level bag of a manifest, or a loose AWB of a manifest — each only once
--   courier_scan_log   one row per AWB per scan (OUTSCAN now; CD inscan, debag, DRS, delivery … later): the AWB's trail
-- Safe to re-run.

if object_id('courier_dps', 'U') is null
create table courier_dps (
  dps_no         varchar(30)    not null primary key,
  branch         varchar(20)    not null,
  to_branch      varchar(20)    null,
  connection     char(1)        not null,                 -- C coloader / V own vehicle / A air
  route_type     char(1)        null,                     -- M metro / S surface / R regional
  vehicle_no     varchar(20)    null,
  new_vehicle_no varchar(20)    null,
  coloader       varchar(100)   null,
  airline        varchar(100)   null,
  cd_no          varchar(50)    null,
  seal_no        varchar(50)    null,
  status         varchar(10)    not null default 'OPEN',  -- OPEN / CLOSED
  financial_year varchar(20)    null,
  div_code       varchar(20)    null,
  created_by     varchar(50)    null,
  created_at     datetime       not null default getdate(),
  closed_by      varchar(50)    null,
  closed_at      datetime       null
);
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_dps_branch')
  create index IX_courier_dps_branch on courier_dps(branch, status);
GO
-- own vehicle: the challan of the trip (dispatch_master). Its truck is the DPS's vehicle and only its manifests' bags go.
if col_length('courier_dps', 'challan_no') is null
  alter table courier_dps add challan_no varchar(30) null;
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_dps_challan')
  create index IX_courier_dps_challan on courier_dps(challan_no);
GO

if object_id('courier_dps_item', 'U') is null
create table courier_dps_item (
  id          int identity      primary key,
  dps_no      varchar(30)       not null,
  item_no     varchar(50)       not null,               -- tblManifestBag.BagNo, or the AWB of a loose docket
  item_type   varchar(10)       not null,               -- MASTER / BAG / PACKET / AWB
  manifest_no varchar(30)       not null,
  to_branch   varchar(20)       null,
  awbs        int               not null default 0,
  pcs         int               not null default 0,
  weight      decimal(18, 2)    not null default 0,
  seal_no     varchar(50)       null,
  scanned_by  varchar(50)       null,
  scanned_at  datetime          not null default getdate()
);
GO
-- a bag, or an AWB of a manifest, goes out once (an AWB is manifested again at every hub, so per manifest)
if not exists (select 1 from sys.indexes where name = 'UX_courier_dps_item')
  create unique index UX_courier_dps_item on courier_dps_item(item_no, manifest_no);
if not exists (select 1 from sys.indexes where name = 'IX_courier_dps_item_dps')
  create index IX_courier_dps_item_dps on courier_dps_item(dps_no);
if not exists (select 1 from sys.indexes where name = 'IX_courier_dps_item_manifest')
  create index IX_courier_dps_item_manifest on courier_dps_item(manifest_no);
GO

if object_id('courier_scan_log', 'U') is null
create table courier_scan_log (
  id       bigint identity  primary key,
  awb_no   varchar(50)      not null,
  event    varchar(20)      not null,                   -- OUTSCAN (later: CD_INSCAN, DEBAG, DRS, DELIVERED, NDR, RTO)
  branch   varchar(20)      not null,
  ref_no   varchar(30)      null,                       -- the DPS / DRS … no.
  bag_no   varchar(50)      null,                       -- the bag it went in (null: loose)
  remarks  varchar(200)     null,
  by_user  varchar(50)      null,
  at       datetime         not null default getdate()
);
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_scan_log_awb')
  create index IX_courier_scan_log_awb on courier_scan_log(awb_no, at);
if not exists (select 1 from sys.indexes where name = 'IX_courier_scan_log_ref')
  create index IX_courier_scan_log_ref on courier_scan_log(ref_no);
GO
