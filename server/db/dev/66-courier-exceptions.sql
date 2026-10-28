-- Courier exceptions (2026-10-26): what goes missing or wrong between two branches is caught where it changes hands and
-- listed in one place (CD Inscan → Exceptions, a line on the Dashboard, a bell notification to both branches + admin).
--   Receive (CD Inscan): the seal scanned on the bag against the seal it left with; the weight on the scale against the
--   dispatch weight (5 % / 0.2 kg); DEPS ticked (damage / excess / pilferage / short). Any of these → rcv_flags, and the
--   bag is NOT auto-arrived: it must be opened and its AWBs scanned. A clean bag is arrived whole at once (auto-arrive).
--   Open (debag): AWBs not found → SHORT; an AWB found that is not on the bag's list → EXCESS (courier_debag).
--   A bag not received 24 h after its DPS closed is listed as not received. A SHORT AWB that turns up → Found (arrived).
-- Safe to re-run.

if col_length('courier_dps_item', 'rcv_seal') is null
  alter table courier_dps_item add
    rcv_seal  varchar(50)  null,    -- the seal scanned at receive
    rcv_flags varchar(100) null;    -- SEAL, WEIGHT, DAMAGE, EXCESS, PILFERAGE, SHORT (comma list)
GO

if col_length('courier_debag', 'resolved_at') is null
  alter table courier_debag add
    resolved_at datetime    null,  -- a SHORT AWB found later (status FOUND)
    resolved_by varchar(50) null;
GO
if not exists (select 1 from sys.indexes where name = 'IX_courier_debag_status')
  create index IX_courier_debag_status on courier_debag(status, scanned_at);
GO

-- the bell notification (hr notification engine, notify.js)
if not exists (select 1 from hr_notification_template where code = 'COURIER_EXCEPTION')
  insert into hr_notification_template(code, name, category, subject, body, send_in_app, send_email, enabled)
  values ('COURIER_EXCEPTION', 'Courier: short / damage / seal / weight', 'courier', '{{title}}', '{{detail}}', 1, 0, 1);
GO
