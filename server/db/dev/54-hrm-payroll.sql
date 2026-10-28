-- HRM phase 3: payroll. Salary components and structures, employee salaries with revision history (approved),
-- statutory rules as settings (PF, ESI, professional tax, TDS), loans and advances with recovery, monthly payroll runs
-- (draft -> approval -> final) read from the locked attendance, adjustments, holds, payslips. Nothing here moves money:
-- payment is only recorded (reference) by the payroll manager after the bank transfer is done outside the system.
-- Idempotent: safe to run again.
set quoted_identifier on;
set ansi_nulls on;
GO

if object_id('hr_salary_component') is null
  create table hr_salary_component (code varchar(20) not null primary key, name nvarchar(100) not null,
    kind varchar(12) not null,                         -- Earning, Deduction, Employer
    statutory varchar(10) null,                        -- PF, ESI, PT, TDS, PF_ER, ESI_ER, LOAN (worked out by the rules)
    taxable bit not null default 1, pf_wage bit not null default 0, esi_wage bit not null default 1, prorate bit not null default 1,
    on_payslip bit not null default 1, sort_order int not null default 100, active bit not null default 1,
    created_at datetime not null default getdate(), updated_by varchar(50) null, updated_at datetime null);

if object_id('hr_salary_structure') is null
  create table hr_salary_structure (code varchar(20) not null primary key, name nvarchar(100) not null, description nvarchar(300) null,
    active bit not null default 1, created_at datetime not null default getdate(), updated_by varchar(50) null, updated_at datetime null);

-- how each earning of a structure is worked out from the monthly gross: Fixed amount, Percent of GROSS or of another
-- component, or Balance (what is left of the gross)
if object_id('hr_salary_structure_line') is null
  create table hr_salary_structure_line (structure_code varchar(20) not null references hr_salary_structure(code),
    component_code varchar(20) not null references hr_salary_component(code), calc varchar(10) not null, value decimal(12,4) not null default 0,
    base varchar(20) null, sort_order int not null default 100, constraint pk_hr_salary_structure_line primary key (structure_code, component_code));

-- an employee's salary from a date; a revision is a new row (Pending until approved), the old ones stay as history
if object_id('hr_employee_salary') is null
  create table hr_employee_salary (id int identity primary key, empcode varchar(20) not null, structure_code varchar(20) not null,
    monthly_gross decimal(12,2) not null, annual_ctc decimal(14,2) not null default 0, effective_from date not null,
    pf_applicable bit not null default 1, esi_applicable bit not null default 1, pt_applicable bit not null default 1,
    tds_monthly decimal(12,2) null,                    -- fixed TDS a month (null = worked out by the slabs)
    status varchar(12) not null default 'Pending', reason nvarchar(300) null,
    created_by varchar(50) null, created_at datetime not null default getdate(), decided_by varchar(50) null, decided_at datetime null, remarks nvarchar(300) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_employee_salary_emp')
  create index ix_hr_employee_salary_emp on hr_employee_salary(empcode, status, effective_from);

if object_id('hr_employee_salary_line') is null
  create table hr_employee_salary_line (salary_id int not null references hr_employee_salary(id), component_code varchar(20) not null,
    amount decimal(12,2) not null, constraint pk_hr_employee_salary_line primary key (salary_id, component_code));

if object_id('hr_loan') is null
  create table hr_loan (id int identity primary key, empcode varchar(20) not null, kind varchar(10) not null,   -- Advance, Loan
    amount decimal(12,2) not null, installments int not null, emi decimal(12,2) not null, start_period char(7) not null,
    recovered decimal(12,2) not null default 0, status varchar(12) not null default 'Pending',   -- Pending, Approved, Rejected, Closed, Cancelled
    reason nvarchar(300) null, disbursed bit not null default 0, disbursed_on date null, disbursed_ref nvarchar(100) null, disbursed_by varchar(50) null,
    requested_by varchar(50) null, requested_at datetime not null default getdate(), decided_by varchar(50) null, decided_at datetime null, remarks nvarchar(300) null);

if object_id('hr_payroll_run') is null
  create table hr_payroll_run (id int identity primary key, period char(7) not null,
    status varchar(12) not null default 'Draft',       -- Draft, Submitted, Approved, Finalized, Cancelled
    employees int not null default 0, gross decimal(14,2) not null default 0, deductions decimal(14,2) not null default 0,
    net decimal(14,2) not null default 0, employer_cost decimal(14,2) not null default 0, warnings nvarchar(max) null,
    created_by varchar(50) null, created_at datetime not null default getdate(), calculated_at datetime null,
    submitted_by varchar(50) null, submitted_at datetime null, approved_at datetime null, finalized_by varchar(50) null, finalized_at datetime null,
    payment_status varchar(10) not null default 'Unpaid', payment_ref nvarchar(100) null, payment_date date null, paid_marked_by varchar(50) null,
    paid_marked_at datetime null, remarks nvarchar(500) null);
if not exists (select 1 from sys.indexes where name = 'ux_hr_payroll_run_period')
  create unique index ux_hr_payroll_run_period on hr_payroll_run(period) where status <> 'Cancelled';

if object_id('hr_payroll_employee') is null
  create table hr_payroll_employee (run_id int not null references hr_payroll_run(id), empcode varchar(20) not null,
    empname nvarchar(200) null, department nvarchar(100) null, designation nvarchar(100) null, branch varchar(20) null, salary_id int null,
    days_in_month decimal(5,1) not null default 0, payable_days decimal(5,1) not null default 0, lop_days decimal(5,1) not null default 0,
    monthly_gross decimal(12,2) not null default 0, earned_gross decimal(12,2) not null default 0, total_deductions decimal(12,2) not null default 0,
    employer_contrib decimal(12,2) not null default 0, net_pay decimal(12,2) not null default 0, pf_wages decimal(12,2) not null default 0,
    esi_wages decimal(12,2) not null default 0,
    on_hold bit not null default 0, hold_reason nvarchar(300) null, constraint pk_hr_payroll_employee primary key (run_id, empcode));

if col_length('hr_payroll_employee', 'pf_wages') is null
  alter table hr_payroll_employee add pf_wages decimal(12,2) not null default 0, esi_wages decimal(12,2) not null default 0;

if object_id('hr_payroll_line') is null
  create table hr_payroll_line (run_id int not null references hr_payroll_run(id), empcode varchar(20) not null, component_code varchar(30) not null,
    name nvarchar(100) not null, kind varchar(12) not null, amount decimal(12,2) not null, sort_order int not null default 100,
    source varchar(12) not null default 'auto', constraint pk_hr_payroll_line primary key (run_id, empcode, component_code));

if object_id('hr_payroll_adjustment') is null
  create table hr_payroll_adjustment (id int identity primary key, run_id int not null references hr_payroll_run(id), empcode varchar(20) not null,
    kind varchar(12) not null, label nvarchar(100) not null, amount decimal(12,2) not null, taxable bit not null default 1,
    reason nvarchar(300) null, created_by varchar(50) null, created_at datetime not null default getdate());

if object_id('hr_loan_recovery') is null
  create table hr_loan_recovery (id int identity primary key, loan_id int not null references hr_loan(id), run_id int not null, period char(7) not null,
    amount decimal(12,2) not null, created_at datetime not null default getdate(), constraint ux_hr_loan_recovery unique (loan_id, period));
GO

create or alter procedure usp_SeedHrmPayroll as
begin
  set nocount on;

  declare @c table (code varchar(20), name nvarchar(100), kind varchar(12), stat varchar(10), taxable bit, pf bit, esi bit, prorate bit, so int);
  insert into @c values
    ('BASIC', 'Basic', 'Earning', null, 1, 1, 1, 1, 10),
    ('HRA', 'House Rent Allowance', 'Earning', null, 1, 0, 1, 1, 20),
    ('CONV', 'Conveyance Allowance', 'Earning', null, 1, 0, 1, 1, 30),
    ('MEDICAL', 'Medical Allowance', 'Earning', null, 1, 0, 1, 1, 40),
    ('SPECIAL', 'Special Allowance', 'Earning', null, 1, 0, 1, 1, 50),
    ('PF', 'Provident Fund', 'Deduction', 'PF', 0, 0, 0, 0, 110),
    ('ESI', 'ESI', 'Deduction', 'ESI', 0, 0, 0, 0, 120),
    ('PT', 'Professional Tax', 'Deduction', 'PT', 0, 0, 0, 0, 130),
    ('TDS', 'Income Tax (TDS)', 'Deduction', 'TDS', 0, 0, 0, 0, 140),
    ('LOAN', 'Loan / Advance Recovery', 'Deduction', 'LOAN', 0, 0, 0, 0, 150),
    ('PF_ER', 'Employer PF', 'Employer', 'PF_ER', 0, 0, 0, 0, 210),
    ('ESI_ER', 'Employer ESI', 'Employer', 'ESI_ER', 0, 0, 0, 0, 220);
  insert into hr_salary_component(code, name, kind, statutory, taxable, pf_wage, esi_wage, prorate, sort_order)
  select code, name, kind, stat, taxable, pf, esi, prorate, so from @c c where not exists (select 1 from hr_salary_component x where x.code = c.code);

  if not exists (select 1 from hr_salary_structure where code = 'STANDARD')
  begin
    insert into hr_salary_structure(code, name, description) values ('STANDARD', 'Standard', 'Basic 50% of gross, HRA 40% of basic, conveyance 1,600, the rest special allowance');
    insert into hr_salary_structure_line(structure_code, component_code, calc, value, base, sort_order) values
      ('STANDARD', 'BASIC', 'Percent', 50, 'GROSS', 10), ('STANDARD', 'HRA', 'Percent', 40, 'BASIC', 20),
      ('STANDARD', 'CONV', 'Fixed', 1600, null, 30), ('STANDARD', 'SPECIAL', 'Balance', 0, null, 50);
  end
  if not exists (select 1 from hr_salary_structure where code = 'WORKER')
  begin
    insert into hr_salary_structure(code, name, description) values ('WORKER', 'Field staff / worker', 'Basic 60% of gross, the rest special allowance');
    insert into hr_salary_structure_line(structure_code, component_code, calc, value, base, sort_order) values
      ('WORKER', 'BASIC', 'Percent', 60, 'GROSS', 10), ('WORKER', 'SPECIAL', 'Balance', 0, null, 50);
  end

  declare @t table (code varchar(50), name nvarchar(100), category varchar(40), subject nvarchar(200), body nvarchar(2000));
  insert into @t values
    ('PAYSLIP_READY', 'Payslip ready', 'payroll', 'Your payslip for {{period}} is ready', 'Net pay {{net}}. Open My Pay to see or print it.'),
    ('PAYROLL_FINALIZED', 'Payroll finalized', 'payroll', 'Payroll {{period}} finalized', '{{employees}} employee(s), net {{net}}. Record the payment once the bank transfer is done.'),
    ('PAYROLL_DUE', 'Payroll due', 'payroll', 'Payroll {{period}} is not finalized yet', 'Prepare the payroll of {{period}} (lock the attendance first).'),
    ('SALARY_REVISED', 'Salary revised', 'payroll', 'Your salary is revised from {{effectiveFrom}}', 'Monthly gross {{gross}}. See My Pay for the breakup.');
  insert into hr_notification_template(code, name, category, subject, body, send_in_app, send_email)
  select t.code, t.name, t.category, t.subject, t.body, 1, 0 from @t t where not exists (select 1 from hr_notification_template x where x.code = t.code);

  declare @w table (code varchar(50), name nvarchar(150), description nvarchar(500), trigger_event varchar(60), source nvarchar(500), actions nvarchar(max));
  insert into @w values
    ('PAYROLL_DUE', 'Payroll due reminder', 'Every day from the set day of the month: if last month''s payroll is not finalized, payroll managers are told and get a task.',
      'schedule.daily', '{"source":"payroll.due"}', '[{"type":"notify","to":["role:PAYROLL_MANAGER"],"template":"PAYROLL_DUE"},{"type":"create_task","assignee":"role:PAYROLL_MANAGER","title":"Prepare payroll {{period}}","dueDays":3}]'),
    ('PAYROLL_FINALIZED_TELL', 'Payroll finalized: tell HR', 'When a payroll run is finalized, HR managers and payroll managers are told.',
      'payroll.finalized', null, '[{"type":"notify","to":["role:HR_MANAGER","role:PAYROLL_MANAGER"],"template":"PAYROLL_FINALIZED"}]');
  insert into hr_workflow(code, name, description, trigger_event, source, conditions, actions, is_system)
  select w.code, w.name, w.description, w.trigger_event, w.source, '[]', w.actions, 1 from @w w where not exists (select 1 from hr_workflow x where x.code = w.code);

  declare @s table (k varchar(60), v nvarchar(500), d nvarchar(300));
  insert into @s values
    ('payroll.require_locked_attendance', '1', 'Payroll is worked out only from a locked attendance month (1 = yes)'),
    ('payroll.approval_chain', 'role:HR_MANAGER', 'Who approves a payroll run before it is finalized (comma list)'),
    ('payroll.salary_chain', 'role:HR_MANAGER', 'Who approves a new salary / revision'),
    ('payroll.loan_chain', 'manager,role:HR_MANAGER', 'Who approves a loan / advance request'),
    ('payroll.loan_max_installments', '24', 'Most instalments a loan can be repaid in'),
    ('payroll.due_day', '5', 'From this day of the month, remind if last month''s payroll is not finalized'),
    ('payroll.round_net', '1', 'Round the net pay to the rupee (1 = yes)'),
    ('payroll.pf_enabled', '1', 'Deduct provident fund (1 = yes)'),
    ('payroll.pf_employee_rate', '12', 'Employee PF, % of PF wages'),
    ('payroll.pf_employer_rate', '12', 'Employer PF, % of PF wages'),
    ('payroll.pf_wage_ceiling', '15000', 'PF wages are counted up to this amount a month'),
    ('payroll.pf_restrict_to_ceiling', '1', 'Work out PF on the ceiling at most (1 = yes)'),
    ('payroll.esi_enabled', '1', 'Deduct ESI (1 = yes)'),
    ('payroll.esi_employee_rate', '0.75', 'Employee ESI, % of ESI wages'),
    ('payroll.esi_employer_rate', '3.25', 'Employer ESI, % of ESI wages'),
    ('payroll.esi_gross_limit', '21000', 'ESI applies when the monthly gross is up to this'),
    ('payroll.pt_enabled', '1', 'Deduct professional tax (1 = yes)'),
    ('payroll.pt_slabs', '7500:0,10000:175,above:200', 'Professional tax a month by earned gross: upto:amount, ..., above:amount'),
    ('payroll.pt_february', '300', 'Professional tax of the top slab in February (empty = same as other months)'),
    ('payroll.tds_enabled', '1', 'Deduct TDS (1 = yes)'),
    ('payroll.tds_slabs', '400000:0,800000:5,1200000:10,1600000:15,2000000:20,2400000:25,above:30', 'Yearly income tax slabs: upto:rate%, ..., above:rate%'),
    ('payroll.tds_standard_deduction', '75000', 'Standard deduction a year'),
    ('payroll.tds_rebate_limit', '1200000', 'No tax when the yearly taxable income is up to this (rebate)'),
    ('payroll.tds_cess', '4', 'Health and education cess, % of the tax');
  insert into hr_setting(setting_key, setting_value, description) select s.k, s.v, s.d from @s s where not exists (select 1 from hr_setting x where x.setting_key = s.k);
end
GO

exec usp_SeedHrmPayroll;
GO

-- HRM menu: Payroll (S304)
create or alter procedure usp_ApplyHrmMenusPhase3 as
begin
  set nocount on;
  if not exists (select 1 from MasterMenu where Menuid = 'M009') return;
  declare @divs varchar(500) = isnull((select string_agg(rtrim(DivCode), ',') from DivisionMaster), 'DIV1001,DIV1002,DIV1003');
  if not exists (select 1 from SubMenu where SubMenuid = 'S304')
    insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division) values ('M009', 'S304', 'Payroll', '#', 'Y', @divs);
  declare @items table (id varchar(10) primary key, name varchar(100), url varchar(200), self bit);
  insert into @items values
    ('SH0401', 'My Pay', 'HRM/My_Pay.aspx', 1),
    ('SH0402', 'Payroll Runs', 'HRM/Payroll_Runs.aspx', 0),
    ('SH0403', 'Employee Salaries', 'HRM/Employee_Salaries.aspx', 0),
    ('SH0404', 'Salary Structures', 'HRM/Salary_Structures.aspx', 0),
    ('SH0405', 'Loans & Advances', 'HRM/Loans_Advances.aspx', 0);
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M009', 'S304', i.name, i.url, 'Y', @divs from @items i where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id);
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  select u.user_id, 'M009', 'S304', i.id, 'Y' from users u cross join @items i
   where i.self = 1 and isnull(u.user_type, '') = 'employee' and ltrim(rtrim(u.user_id)) <> 'admin'
     and not exists (select 1 from Employee_Permission x where x.Employeeid = u.user_id and x.Sub_SubMenuid = i.id);
end
GO

exec usp_ApplyHrmMenusPhase3;
GO
