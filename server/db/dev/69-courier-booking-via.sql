-- Courier booking: Self / Forward (2026-10-28, courier booking copy) — the box beside the AWB no.: delivered by our own
-- network (SELF) or handed on to another carrier (FORWARD). Safe to re-run.

if col_length('courier_booking', 'via') is null
  alter table courier_booking add via varchar(10) not null constraint DF_courier_booking_via default 'SELF';
GO
