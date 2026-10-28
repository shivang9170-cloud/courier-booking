-- Courier rate master (2026-10-26): one screen, COURIER → Rates → Rate Master (Courier/Rate_Master.aspx). The rate card
-- of General (walk-in), a client, or the franchises (all, or one franchise) is uploaded from Excel in slab columns:
--   Service | Content | From | To | 0.25 | 0.5 | 1 | 2 | ADD 0.5 | MIN
-- (the slab headers are the client's own: "upto" weights, then "ADD x" = each further x kg). The card's basis — ZONE
-- (courier_pin_zone, the client's PIN → zone list, uploaded on the same screen), STATE, CITY, LOCATION or PIN — says what
-- From / To hold; From blank = from anywhere. The card also carries COD %, FOV % and ODA charges. A booking's freight is
-- worked out from it (server/src/modules/courier/rates.service.js): the client's card, else General.
--   courier_rate_card  one active card per rate-for + party (an upload replaces it; the old one stays, inactive)
--   courier_rate_line  its lanes: service, content, from, to, the slabs (JSON [{upto, rate}]), ADD per / rate, minimum
-- Safe to re-run.

if object_id('courier_rate_card', 'U') is null
create table courier_rate_card (
  id          int identity      primary key,
  rate_for    varchar(10)       not null,              -- GENERAL / CLIENT / FRANCHISE
  party_code  varchar(30)       not null default '',   -- the client / franchise; '' = all
  party_name  varchar(150)      null,
  basis       varchar(10)       not null,              -- ZONE / STATE / CITY / LOCATION / PIN
  cod_pct     decimal(9, 3)     not null default 0,    -- COD charge: % of the COD amount, at least cod_min
  cod_min     decimal(18, 2)    not null default 0,
  fov_pct     decimal(9, 3)     not null default 0,    -- FOV / insurance: % of the invoice value, at least fov_min
  fov_min     decimal(18, 2)    not null default 0,
  oda_awb     decimal(18, 2)    not null default 0,    -- ODA: per AWB, or per kg — the larger
  oda_kg      decimal(18, 2)    not null default 0,
  file_name   varchar(200)      null,
  lines       int               not null default 0,
  active      bit               not null default 1,
  uploaded_by varchar(50)       null,
  uploaded_at datetime          not null default getdate()
);
GO
if not exists (select 1 from sys.indexes where name = 'UX_courier_rate_card_active')
  create unique index UX_courier_rate_card_active on courier_rate_card(rate_for, party_code) where active = 1;
GO

if object_id('courier_rate_line', 'U') is null
create table courier_rate_line (
  id          int identity      primary key,
  card_id     int               not null,
  service     varchar(20)       not null,              -- booking mode code (EX, AI …) or ALL
  content     varchar(10)       not null,              -- DOX / NONDOX / ALL
  from_value  varchar(60)       not null default '',   -- '' = from anywhere
  to_value    varchar(60)       not null,
  slabs       nvarchar(2000)    not null,              -- [{"upto":0.5,"rate":30},…]
  add_per     decimal(9, 3)     null,                  -- each further add_per kg …
  add_rate    decimal(18, 2)    null,                  -- … costs add_rate
  min_charge  decimal(18, 2)    null
);
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_rate_line_card')
  create index IX_courier_rate_line_card on courier_rate_line(card_id, to_value);
GO

-- the screen, under COURIER → Rates (group S413); the API checks this page (pageRights.js 'courier-rates')
create or alter procedure usp_ApplyCourierRateMenu as
begin
  set nocount on;
  declare @div varchar(200) = isnull((select top 1 division from SubMenu where SubMenuid = 'S410'), 'DIV1001,DIV1002,DIV1003');
  if not exists (select 1 from SubMenu where SubMenuid = 'S413')
    insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division) values ('M010', 'S413', 'Rates', '#', 'Y', @div);
  if not exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SCR1')
    insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
    values ('SCR1', 'M010', 'S413', 'Rate Master (Excel)', 'Courier/Rate_Master.aspx', 'Y', @div);
end
GO
exec usp_ApplyCourierRateMenu;
GO
