-- HRM phase 2 (2026-10-21): attendance and leave — server/src/modules/hr/attendance.service.js, leave.service.js.
--   hr_shift, hr_holiday                 shifts (timings, grace, half / full day, overtime) and holiday calendars
--   hr_punch                             raw check-in / check-out (web, manual, regularization)
--   hr_attendance                        one row per employee per day, calculated from the punches, leave, holidays and
--                                        weekly offs (work, late, early, overtime, status); locked with its month
--   hr_attendance_period                 month lock (attendance finalized for payroll)
--   hr_regularization                    missing / wrong punch, on duty, work from home requests (approval)
--   hr_leave_type                        leave policies (quota, accrual, carry forward, half day, notice, sandwich …)
--   hr_leave_balance, hr_leave_ledger    balances per year and every movement (opening, accrual, used, cancel, adjust …)
--   hr_leave_request                     applications (approval chain from the leave type)
-- Seeds a general shift, the usual leave types, templates, workflows, jobs, settings and the HRM menu items.
-- Safe to re-run, also on the live database (the API applies it when it starts).
set quoted_identifier on;
set ansi_nulls on;

if object_id('hr_shift') is null
  create table hr_shift (code varchar(20) not null primary key, name nvarchar(100) not null, start_time time not null, end_time time not null,
    break_minutes int not null default 60, grace_minutes int not null default 10, early_grace_minutes int not null default 10,
    half_day_minutes int not null default 240, full_day_minutes int not null default 480, overtime_after_minutes int not null default 30,
    active bit not null default 1);

if object_id('hr_holiday') is null
  create table hr_holiday (id int identity primary key, holiday_date date not null, name nvarchar(100) not null,
    holiday_type varchar(20) not null default 'Public', branch_code varchar(20) null, active bit not null default 1);
if not exists (select 1 from sys.indexes where name = 'ux_hr_holiday')
  create unique index ux_hr_holiday on hr_holiday(holiday_date, branch_code) where active = 1;

if object_id('hr_punch') is null
  create table hr_punch (id bigint identity primary key, empcode varchar(20) not null, punch_time datetime not null, punch_type varchar(5) not null,
    source varchar(20) not null default 'web', ip varchar(45) null, note nvarchar(200) null, created_by varchar(50) null,
    created_at datetime not null default getdate(), is_deleted bit not null default 0);
if not exists (select 1 from sys.indexes where name = 'ix_hr_punch')
  create index ix_hr_punch on hr_punch(empcode, punch_time);

if object_id('hr_attendance') is null
  create table hr_attendance (id bigint identity primary key, empcode varchar(20) not null, att_date date not null, shift_code varchar(20) null,
    in_time datetime null, out_time datetime null, work_minutes int not null default 0, late_minutes int not null default 0,
    early_minutes int not null default 0, overtime_minutes int not null default 0, status varchar(20) not null,
    leave_code varchar(20) null, leave_days decimal(4, 1) not null default 0, is_manual bit not null default 0, is_locked bit not null default 0,
    remarks nvarchar(300) null, calculated_at datetime null, updated_by varchar(50) null, updated_at datetime null,
    constraint ux_hr_attendance unique (empcode, att_date));
if not exists (select 1 from sys.indexes where name = 'ix_hr_attendance_date')
  create index ix_hr_attendance_date on hr_attendance(att_date, status);

if object_id('hr_attendance_period') is null
  create table hr_attendance_period (period char(7) not null primary key, locked bit not null default 0, locked_by varchar(50) null,
    locked_at datetime null, remarks nvarchar(300) null);

if object_id('hr_regularization') is null
  create table hr_regularization (id bigint identity primary key, empcode varchar(20) not null, att_date date not null, kind varchar(30) not null,
    in_time datetime null, out_time datetime null, reason nvarchar(500) not null, status varchar(20) not null default 'Pending',
    requested_by varchar(50) null, requested_at datetime not null default getdate(), decided_by varchar(50) null, decided_at datetime null,
    remarks nvarchar(500) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_regularization')
  create index ix_hr_regularization on hr_regularization(empcode, att_date);

if object_id('hr_leave_type') is null
  create table hr_leave_type (code varchar(20) not null primary key, name nvarchar(100) not null, paid bit not null default 1,
    annual_quota decimal(5, 1) not null default 0, accrual varchar(10) not null default 'Yearly', carry_forward_max decimal(5, 1) not null default 0,
    max_per_request decimal(5, 1) null, min_notice_days int not null default 0, allow_half_day bit not null default 1,
    allow_negative bit not null default 0, document_after_days decimal(5, 1) null, sandwich bit not null default 0,
    gender varchar(10) null, approval_chain varchar(200) not null default 'manager', color varchar(20) null, active bit not null default 1);

if object_id('hr_leave_balance') is null
  create table hr_leave_balance (empcode varchar(20) not null, leave_code varchar(20) not null references hr_leave_type(code), leave_year int not null,
    opening decimal(6, 1) not null default 0, accrued decimal(6, 1) not null default 0, used decimal(6, 1) not null default 0,
    adjusted decimal(6, 1) not null default 0, lapsed decimal(6, 1) not null default 0,
    constraint pk_hr_leave_balance primary key (empcode, leave_code, leave_year));

if object_id('hr_leave_ledger') is null
  create table hr_leave_ledger (id bigint identity primary key, empcode varchar(20) not null, leave_code varchar(20) not null, leave_year int not null,
    txn_date date not null, kind varchar(20) not null, days decimal(6, 1) not null, ref varchar(60) null, remarks nvarchar(300) null,
    entry_key varchar(150) null, created_by varchar(50) null, created_at datetime not null default getdate());
if not exists (select 1 from sys.indexes where name = 'ux_hr_leave_ledger_key')
  create unique index ux_hr_leave_ledger_key on hr_leave_ledger(entry_key) where entry_key is not null;
if not exists (select 1 from sys.indexes where name = 'ix_hr_leave_ledger')
  create index ix_hr_leave_ledger on hr_leave_ledger(empcode, leave_code, leave_year);

if object_id('hr_leave_request') is null
  create table hr_leave_request (id bigint identity primary key, empcode varchar(20) not null, leave_code varchar(20) not null references hr_leave_type(code),
    from_date date not null, to_date date not null, from_half bit not null default 0, to_half bit not null default 0, days decimal(5, 1) not null,
    reason nvarchar(500) not null, contact varchar(50) null, document_id bigint null, status varchar(20) not null default 'Pending',
    requested_by varchar(50) null, requested_at datetime not null default getdate(), decided_by varchar(50) null, decided_at datetime null,
    remarks nvarchar(500) null, cancelled_by varchar(50) null, cancelled_at datetime null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_leave_request')
  create index ix_hr_leave_request on hr_leave_request(empcode, from_date, to_date, status);
GO

create or alter procedure usp_SeedHrmAttendanceLeave as
begin
  set nocount on;
  if not exists (select 1 from hr_shift)
    insert into hr_shift(code, name, start_time, end_time, break_minutes, grace_minutes, early_grace_minutes, half_day_minutes, full_day_minutes, overtime_after_minutes)
    values ('GEN', 'General 09:30 - 18:30', '09:30', '18:30', 60, 15, 15, 240, 480, 30),
           ('MRN', 'Morning 06:00 - 14:00', '06:00', '14:00', 30, 10, 10, 210, 420, 30),
           ('EVE', 'Evening 14:00 - 22:00', '14:00', '22:00', 30, 10, 10, 210, 420, 30);

  declare @lt table (code varchar(20), name nvarchar(100), paid bit, quota decimal(5,1), accrual varchar(10), cf decimal(5,1), maxreq decimal(5,1),
                     notice int, half bit, neg bit, docafter decimal(5,1), sandwich bit, chain varchar(200), color varchar(20));
  insert into @lt values
    ('CL', 'Casual Leave', 1, 12, 'Monthly', 0, 3, 1, 1, 0, null, 0, 'manager', 'blue'),
    ('SL', 'Sick Leave', 1, 12, 'Yearly', 0, null, 0, 1, 0, 2, 0, 'manager', 'orange'),
    ('EL', 'Earned / Annual Leave', 1, 18, 'Monthly', 30, 15, 7, 0, 0, null, 1, 'manager,role:HR_MANAGER', 'green'),
    ('LWP', 'Leave Without Pay', 0, 0, 'None', 0, null, 0, 1, 1, null, 0, 'manager,role:HR_MANAGER', 'red');
  insert into hr_leave_type(code, name, paid, annual_quota, accrual, carry_forward_max, max_per_request, min_notice_days, allow_half_day, allow_negative,
                            document_after_days, sandwich, approval_chain, color)
  select code, name, paid, quota, accrual, cf, maxreq, notice, half, neg, docafter, sandwich, chain, color from @lt l
   where not exists (select 1 from hr_leave_type x where x.code = l.code);

  if not exists (select 1 from hr_doc_type where code = 'MEDICAL')
    insert into hr_doc_type(code, name, applies_to, mandatory, has_expiry) values ('MEDICAL', 'Medical certificate', 'employee', 0, 0);

  declare @t table (code varchar(50), name nvarchar(100), category varchar(40), subject nvarchar(200), body nvarchar(2000));
  insert into @t values
    ('ATTENDANCE_EXCEPTION', 'Attendance exception', 'attendance', 'Attendance {{date}}: {{exception}}', '{{employeeName}}: {{exception}} on {{date}}. Please regularize if this is not right.'),
    ('LEAVE_SUBMITTED', 'Leave applied', 'leave', '{{employeeName}} applied for {{leaveType}}', '{{days}} day(s) from {{from}} to {{to}}: {{reason}}');
  insert into hr_notification_template(code, name, category, subject, body, send_in_app, send_email)
  select t.code, t.name, t.category, t.subject, t.body, 1, 0 from @t t where not exists (select 1 from hr_notification_template x where x.code = t.code);

  declare @w table (code varchar(50), name nvarchar(150), description nvarchar(500), trigger_event varchar(60), source nvarchar(500), actions nvarchar(max));
  insert into @w values
    ('ATTENDANCE_EXCEPTIONS', 'Attendance exceptions', 'Every day: yesterday''s late arrivals, missing check-outs and absences are told to the employee and his manager.',
      'schedule.daily', '{"source":"attendance.exceptions"}', '[{"type":"notify","to":["employee","manager"],"template":"ATTENDANCE_EXCEPTION"}]'),
    ('LEAVE_SUBMITTED_HR', 'Leave applied: tell HR', 'When leave is applied, HR Executives see it (the approvers are told by the approval itself).',
      'leave.submitted', null, '[{"type":"notify","to":["role:HR_EXECUTIVE"],"template":"LEAVE_SUBMITTED"}]');
  insert into hr_workflow(code, name, description, trigger_event, source, conditions, actions, is_system)
  select w.code, w.name, w.description, w.trigger_event, w.source, '[]', w.actions, 1 from @w w where not exists (select 1 from hr_workflow x where x.code = w.code);

  declare @j table (code varchar(50), name nvarchar(150), description nvarchar(300), interval_minutes int);
  insert into @j values
    ('ATTENDANCE_CALC', 'Calculate attendance', 'Works out today''s and yesterday''s attendance of every employee from the punches, leave, holidays and weekly offs', 30),
    ('LEAVE_ACCRUAL', 'Leave credits', 'Credits monthly / yearly leave, carries forward and lapses balances at the start of the leave year', 720);
  insert into hr_job(code, name, description, interval_minutes, next_run_at)
  select j.code, j.name, j.description, j.interval_minutes, getdate() from @j j where not exists (select 1 from hr_job x where x.code = j.code);
  update x set name = j.name, description = j.description from hr_job x join @j j on j.code = x.code where x.name <> j.name or isnull(x.description, '') <> j.description;

  declare @s table (k varchar(60), v nvarchar(500), d nvarchar(300));
  insert into @s values
    ('attendance.default_shift', 'GEN', 'Shift of employees without one'),
    ('attendance.punch_gap_minutes', '2', 'A second punch within this many minutes is ignored'),
    ('attendance.regularization_days', '7', 'How many days back an employee may ask to regularize'),
    ('attendance.regularization_chain', 'manager', 'Who approves regularizations (manager, role:HR_EXECUTIVE …, comma list)'),
    ('attendance.ip_allow', '', 'Check-in only from these IP prefixes (comma list, empty = anywhere)'),
    ('leave.year_start_month', '1', 'Leave year starts in this month (1 = January, 4 = April)'),
    ('leave.prorate_joiners', '1', 'New joiners get the yearly quota for the months left (1 = yes)');
  insert into hr_setting(setting_key, setting_value, description) select s.k, s.v, s.d from @s s where not exists (select 1 from hr_setting x where x.setting_key = s.k);
end
GO

exec usp_SeedHrmAttendanceLeave;
GO

-- HRM menu: Attendance (S302) and Leave (S303)
create or alter procedure usp_ApplyHrmMenusPhase2 as
begin
  set nocount on;
  if not exists (select 1 from MasterMenu where Menuid = 'M009') return;
  declare @divs varchar(500) = isnull((select string_agg(rtrim(DivCode), ',') from DivisionMaster), 'DIV1001,DIV1002,DIV1003');
  declare @subs table (id varchar(10) primary key, name varchar(100));
  insert into @subs values ('S302', 'Attendance'), ('S303', 'Leave');
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select 'M009', s.id, s.name, '#', 'Y', @divs from @subs s where not exists (select 1 from SubMenu x where x.SubMenuid = s.id);
  declare @items table (id varchar(10) primary key, sub varchar(10), name varchar(100), url varchar(200), self bit);
  insert into @items values
    ('SH0201', 'S302', 'My Attendance', 'HRM/My_Attendance.aspx', 1),
    ('SH0202', 'S302', 'Attendance Register', 'HRM/Attendance_Register.aspx', 0),
    ('SH0203', 'S302', 'Shifts', 'HRM/Shifts.aspx', 0),
    ('SH0204', 'S302', 'Holidays', 'HRM/Holidays.aspx', 0),
    ('SH0301', 'S303', 'My Leave', 'HRM/My_Leave.aspx', 1),
    ('SH0302', 'S303', 'Leave Register', 'HRM/Leave_Register.aspx', 0),
    ('SH0303', 'S303', 'Leave Types & Policies', 'HRM/Leave_Types.aspx', 0);
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M009', i.sub, i.name, i.url, 'Y', @divs from @items i where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id);
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  select u.user_id, 'M009', i.sub, i.id, 'Y' from users u cross join @items i
   where i.self = 1 and isnull(u.user_type, '') = 'employee' and ltrim(rtrim(u.user_id)) <> 'admin'
     and not exists (select 1 from Employee_Permission x where x.Employeeid = u.user_id and x.Sub_SubMenuid = i.id);
end
GO

exec usp_ApplyHrmMenusPhase2;
GO
