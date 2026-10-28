-- Courier booking (2026-10-25): the courier screens "Booking NONDOX" (parcels) and "Booking DOX" (documents), one dense
-- page like the courier software the client knows (client/src/pages/courier/CourierBookingPage.jsx). A booking is still
-- a docket (grn_master and its child tables, saved by /api/dockets); what a courier booking adds is kept here:
--   courier_booking        one row per AWB: VAS, sale type, customer ref, pickup, e-mails, COD / to-pay, payment split…
--   courier_booking_piece  one row per piece (box) of the AWB: its ref, weight and size
--   courier_pin_zone       the client's own rate zone of each PIN code (uploaded from Excel; empty until then)
-- Menu: OPERATION → Docket → "Booking NONDOX" / "Booking DOX" (above Docket Entry). Safe to run again.

if object_id('courier_booking', 'U') is null
create table courier_booking (
  docket_no       varchar(30)   not null primary key,
  vas             varchar(10)   not null default 'NORMAL',   -- NORMAL / TOPAY / COD / TOPAY+COD
  sale_type       varchar(10)   not null default 'CASH',     -- CASH / CREDIT / FOC
  cust_ref_no     varchar(60)   null,
  source          varchar(10)   null,                        -- B branch / C customer pickup / D drop at counter / V franchise
  pickup_by       varchar(30)   null,                        -- employee code
  route_type      varchar(10)   null,
  vehicle_no      varchar(20)   null,
  new_vehicle_no  varchar(20)   null,
  pick_type       varchar(10)   null,
  sender_email    varchar(100)  null,
  receiver_email  varchar(100)  null,
  transporter_id  varchar(30)   null,
  risk            varchar(10)   null,                        -- NONE / OWNER / CARRIER
  paper_type      varchar(10)   null,                        -- NONE / INVOICE / EWAY / CHALLAN
  topay_amount    decimal(12,2) not null default 0,
  cod_amount      decimal(12,2) not null default 0,
  coll_mode       varchar(10)   null,                        -- CASH / DD / CHEQUE (COD collection)
  dd_chq_favor    varchar(100)  null,
  pay_mode        varchar(10)   null,                        -- CASH / UPI / CASH+UPI (counter payment)
  cash_amount     decimal(12,2) not null default 0,
  upi_amount      decimal(12,2) not null default 0,
  trans_no        varchar(60)   null,
  pkg_box         varchar(30)   null,
  box_no          varchar(30)   null,
  vol_divisor     int           not null default 5000,       -- L x B x H (cm) / divisor = volumetric kg
  created_by      varchar(60)   null,
  created_at      datetime      not null default getdate(),
  updated_at      datetime      null
);
GO

if object_id('courier_booking_piece', 'U') is null
begin
  create table courier_booking_piece (
    id             int identity(1,1) primary key,
    docket_no      varchar(30)   not null,
    sn             int           not null,
    ref_no         varchar(60)   null,
    xb_ref         varchar(60)   null,
    actual_weight  decimal(10,3) not null default 0,
    length_cm      decimal(10,2) not null default 0,
    breadth_cm     decimal(10,2) not null default 0,
    height_cm      decimal(10,2) not null default 0,
    vol_weight     decimal(10,3) not null default 0,
    charge_weight  decimal(10,3) not null default 0
  );
  create index IX_courier_booking_piece_docket on courier_booking_piece (docket_no, sn);
end
GO

if object_id('courier_pin_zone', 'U') is null
create table courier_pin_zone (
  pin_code   varchar(6)  not null primary key,
  zone       varchar(20) not null,
  updated_at datetime    not null default getdate()
);
GO

-- the two menu items, under the menu that has Docket Entry; ids SBK1 / SBK2 sort before it (SS01)
create or alter procedure usp_ApplyCourierBookingMenu as
begin
  set nocount on;
  declare @menu varchar(10), @sub varchar(10), @div varchar(200);
  select top 1 @menu = Menuid, @sub = SubMenuid, @div = division from Sub_SubMenu
   where SubMenuUrl = 'Operation/GrnEntry.aspx?x=0' order by SubSubMenuId;
  if @sub is null return;
  if not exists (select 1 from Sub_SubMenu where SubMenuUrl = 'Courier/Booking.aspx?t=NONDOX') and not exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SBK1')
    insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('SBK1', @menu, @sub, 'Booking NONDOX', 'Courier/Booking.aspx?t=NONDOX', 'Y', isnull(@div, 'DIV1001,DIV1002,DIV1003'));
  if not exists (select 1 from Sub_SubMenu where SubMenuUrl = 'Courier/Booking.aspx?t=DOX') and not exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SBK2')
    insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('SBK2', @menu, @sub, 'Booking DOX', 'Courier/Booking.aspx?t=DOX', 'Y', isnull(@div, 'DIV1001,DIV1002,DIV1003'));
end
GO

exec usp_ApplyCourierBookingMenu;
GO
