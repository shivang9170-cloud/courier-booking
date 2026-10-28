-- Courier CD Inscan (bag receive) + bag open (debag) at the receiving branch (2026-10-26). One screen, two options
-- (Courier/CD_Inscan.aspx). API: server/src/modules/courier/cdinscan.service.js.
--   Receive: a bag / loose AWB of a closed DPS meant for this branch is scanned off the vehicle — weight, DEPS (damage /
--            excess / pilferage / short) and remarks kept on its courier_dps_item row. A loose AWB is arrived at once.
--   Open:    a received bag is opened and its AWBs scanned (a smaller bag inside counts for all its AWBs); Close Bag
--            arrives the AWBs found and records the rest SHORT.
-- "Arrived" is what the old Arrival Entry wrote (Arrival_entry / Arrival_Packg, the docket's grn_docket_charge row at this
-- branch, Manifest_grn / grn_master / mainfest_entry statuses, docket_tracking), so DRS, Delivery and the next manifest
-- from this branch work on it unchanged. One Arrival_entry per DPS per receiving branch; challan_no holds the DPS's
-- challan, else the DPS no. Safe to re-run.

if col_length('courier_dps_item', 'rcv_at') is null
  alter table courier_dps_item add
    rcv_at      datetime       null,
    rcv_by      varchar(50)    null,
    rcv_branch  varchar(20)    null,
    rcv_weight  decimal(18, 2) null,           -- on the scale at receive (WT machine)
    rcv_deps    varchar(10)    null,           -- D / E / P / S
    rcv_remarks varchar(200)   null,
    rcv_vehicle varchar(20)    null,           -- the vehicle it came on, if replaced on the way
    arrival_no  varchar(30)    null,           -- Arrival_entry its AWBs were arrived on
    debag_at    datetime       null,           -- bag opened and closed
    debag_by    varchar(50)    null;
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_dps_item_rcv')
  create index IX_courier_dps_item_rcv on courier_dps_item(to_branch, rcv_at);
GO

if object_id('courier_debag', 'U') is null
create table courier_debag (
  id          int identity     primary key,
  item_id     int              not null,      -- courier_dps_item.id of the bag
  bag_no      varchar(50)      not null,
  dps_no      varchar(30)      not null,
  manifest_no varchar(30)      not null,
  branch      varchar(20)      not null,
  awb_no      varchar(50)      not null,
  packages    int              not null default 0,
  weight      decimal(18, 2)   not null default 0,
  status      varchar(10)      not null,      -- SCANNED (bag open) → RECEIVED / SHORT (bag closed)
  scanned_by  varchar(50)      null,
  scanned_at  datetime         not null default getdate()
);
GO
if not exists (select 1 from sys.indexes where name = 'UX_courier_debag')
  create unique index UX_courier_debag on courier_debag(item_id, awb_no);
GO
