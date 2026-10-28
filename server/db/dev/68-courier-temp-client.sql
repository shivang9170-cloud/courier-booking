-- Temporary clients (2026-10-27, courier booking copy): every new sender / receiver of a courier booking is remembered here,
-- so the next booking finds them by name or mobile and fills the rest. A person is one mobile number; a later booking
-- with the same mobile updates the details. One that no booking has used for 30 days is deleted by the API
-- (server/src/modules/courier/booking.service.js purgeTempClients: at start and every few hours).
-- A contract client (client_Master) or a saved consignor / consignee (Consignor master) is not copied here.
-- Safe to re-run.

if object_id('courier_temp_client', 'U') is null
create table courier_temp_client (
  id           int identity   primary key,
  mobile       varchar(15)    not null,
  name         varchar(200)   not null,
  address      varchar(500)   null,
  city         varchar(100)   null,           -- city name, as on the docket
  city_code    varchar(20)    null,
  state        varchar(100)   null,
  pin_code     varchar(10)    null,
  gstin        varchar(20)    null,
  created_by   varchar(50)    null,
  created_on   datetime       not null default getdate(),
  last_used_on datetime       not null default getdate()   -- the last booking it was on: 30 days after it, deleted
);
GO
if not exists (select 1 from sys.indexes where name = 'UX_courier_temp_client_mobile')
  create unique index UX_courier_temp_client_mobile on courier_temp_client(mobile);
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_temp_client_name')
  create index IX_courier_temp_client_name on courier_temp_client(name);
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_temp_client_used')
  create index IX_courier_temp_client_used on courier_temp_client(last_used_on);
GO
