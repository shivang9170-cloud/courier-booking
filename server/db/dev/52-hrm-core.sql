-- HRM foundation (phase 1, 2026-10-21) — server/src/modules/hr, pages client/src/pages/hr.
--   roles & rights   hr_role, hr_role_permission (module × view / create / edit / approve / export / delete), hr_user_role
--   employee         hr_employee (HR profile over employee_master: manager, status, probation, contract, bank, statutory nos.,
--                    emergency contact), hr_employee_history (every change), hr_doc_type, hr_document (files, expiry, verification)
--   engine           hr_event (outbox of business events), hr_workflow (trigger, conditions, predefined actions),
--                    hr_workflow_execution / hr_workflow_log (one traceable execution id per run), hr_job / hr_job_run (scheduler)
--   people work      hr_notification (+ template, preference), hr_approval (approval steps), hr_task
--   control          hr_audit_log, hr_setting
-- Seeds the 10 roles with their default rights, the notification templates, the system workflows, the scheduled jobs, the
-- settings and the HRM menu (M009). Safe to re-run, also on the live database (the API applies it when it starts).

set quoted_identifier on;   -- the filtered unique indexes need it (sqlcmd starts with it off)
set ansi_nulls on;

if object_id('hr_role') is null
  create table hr_role (code varchar(30) not null primary key, name nvarchar(100) not null, description nvarchar(300) null,
    is_system bit not null default 1, created_at datetime not null default getdate());

if object_id('hr_role_permission') is null
  create table hr_role_permission (role_code varchar(30) not null references hr_role(code), module varchar(40) not null,
    can_view bit not null default 0, can_create bit not null default 0, can_edit bit not null default 0, can_approve bit not null default 0,
    can_export bit not null default 0, can_delete bit not null default 0, constraint pk_hr_role_permission primary key (role_code, module));

if object_id('hr_user_role') is null
  create table hr_user_role (empcode varchar(20) not null, role_code varchar(30) not null references hr_role(code),
    assigned_by varchar(50) null, assigned_at datetime not null default getdate(), constraint pk_hr_user_role primary key (empcode, role_code));

if object_id('hr_employee') is null
  create table hr_employee (empcode varchar(20) not null primary key, reporting_manager varchar(20) null,
    employment_status varchar(20) not null default 'Active', employee_type varchar(20) not null default 'Permanent',
    joining_date date null, probation_months int null, probation_end date null, confirmed_on date null, contract_end date null,
    notice_days int null, shift_code varchar(20) null, weekly_off varchar(30) null,
    work_email varchar(100) null, personal_email varchar(100) null,
    bank_name nvarchar(100) null, bank_account varchar(30) null, bank_ifsc varchar(11) null,
    pan varchar(10) null, uan varchar(20) null, esi_no varchar(20) null, aadhaar_last4 varchar(4) null,
    emergency_name nvarchar(100) null, emergency_relation nvarchar(50) null, emergency_phone varchar(15) null,
    exit_date date null, created_at datetime not null default getdate(), updated_by varchar(50) null, updated_at datetime null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_employee_manager')
  create index ix_hr_employee_manager on hr_employee(reporting_manager);

if object_id('hr_employee_history') is null
  create table hr_employee_history (id bigint identity primary key, empcode varchar(20) not null, kind varchar(20) not null,
    field varchar(50) not null, old_value nvarchar(400) null, new_value nvarchar(400) null, effective_date date null,
    reason nvarchar(300) null, changed_by varchar(50) null, changed_at datetime not null default getdate());
if not exists (select 1 from sys.indexes where name = 'ix_hr_employee_history')
  create index ix_hr_employee_history on hr_employee_history(empcode, changed_at desc);

if object_id('hr_doc_type') is null
  create table hr_doc_type (code varchar(30) not null primary key, name nvarchar(100) not null, applies_to varchar(20) not null default 'employee',
    mandatory bit not null default 0, has_expiry bit not null default 0, active bit not null default 1);

if object_id('hr_document') is null
  create table hr_document (id bigint identity primary key, owner_type varchar(20) not null, owner_id varchar(30) not null,
    doc_type varchar(30) not null, title nvarchar(150) null, file_name nvarchar(200) not null, content_type varchar(60) not null,
    size_bytes int not null, data varbinary(max) not null, expiry_date date null, status varchar(20) not null default 'Pending',
    verified_by varchar(50) null, verified_at datetime null, remarks nvarchar(300) null,
    uploaded_by varchar(50) null, uploaded_at datetime not null default getdate(),
    is_deleted bit not null default 0, deleted_by varchar(50) null, deleted_at datetime null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_document_owner')
  create index ix_hr_document_owner on hr_document(owner_type, owner_id, is_deleted);

if object_id('hr_notification') is null
  create table hr_notification (id bigint identity primary key, recipient varchar(50) not null, title nvarchar(200) not null,
    body nvarchar(1000) null, link varchar(300) null, category varchar(40) null, event_key varchar(200) null,
    is_read bit not null default 0, read_at datetime null, email_status varchar(20) null, email_error nvarchar(300) null,
    email_attempts int not null default 0, created_at datetime not null default getdate());
if not exists (select 1 from sys.indexes where name = 'ux_hr_notification_event')
  create unique index ux_hr_notification_event on hr_notification(recipient, event_key) where event_key is not null;
if not exists (select 1 from sys.indexes where name = 'ix_hr_notification_recipient')
  create index ix_hr_notification_recipient on hr_notification(recipient, is_read, created_at desc);

if object_id('hr_notification_template') is null
  create table hr_notification_template (code varchar(50) not null primary key, name nvarchar(100) not null, category varchar(40) not null,
    subject nvarchar(200) not null, body nvarchar(2000) not null, send_in_app bit not null default 1, send_email bit not null default 0,
    enabled bit not null default 1, updated_by varchar(50) null, updated_at datetime null);

if object_id('hr_notification_pref') is null
  create table hr_notification_pref (recipient varchar(50) not null, category varchar(40) not null, in_app bit not null default 1,
    email bit not null default 1, constraint pk_hr_notification_pref primary key (recipient, category));

if object_id('hr_approval') is null
  create table hr_approval (id bigint identity primary key, approval_type varchar(40) not null, entity_id varchar(40) not null,
    title nvarchar(200) not null, requested_by varchar(50) null, requested_at datetime not null default getdate(),
    step int not null default 1, total_steps int not null default 1, approver varchar(50) null, approver_role varchar(30) null,
    status varchar(20) not null default 'Pending', due_at datetime null, reminded_at datetime null, reminders int not null default 0,
    escalated_at datetime null, escalated_to varchar(50) null, decided_by varchar(50) null, decided_at datetime null,
    remarks nvarchar(500) null, data nvarchar(max) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_approval_approver')
  create index ix_hr_approval_approver on hr_approval(status, approver, approver_role);
if not exists (select 1 from sys.indexes where name = 'ix_hr_approval_entity')
  create index ix_hr_approval_entity on hr_approval(approval_type, entity_id);

if object_id('hr_task') is null
  create table hr_task (id bigint identity primary key, task_type varchar(40) not null, title nvarchar(200) not null,
    description nvarchar(1000) null, entity_type varchar(30) null, entity_id varchar(40) null, employee varchar(20) null,
    assignee varchar(50) null, assignee_role varchar(30) null, due_date date null, status varchar(20) not null default 'Open',
    completed_by varchar(50) null, completed_at datetime null, remarks nvarchar(500) null, created_by varchar(50) null,
    created_at datetime not null default getdate(), reminded_at datetime null, source_key varchar(200) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_task_assignee')
  create index ix_hr_task_assignee on hr_task(status, assignee, assignee_role);
if not exists (select 1 from sys.indexes where name = 'ux_hr_task_source')
  create unique index ux_hr_task_source on hr_task(source_key) where source_key is not null;

if object_id('hr_audit_log') is null
  create table hr_audit_log (id bigint identity primary key, at datetime not null default getdate(), user_id varchar(50) null,
    action varchar(40) not null, entity varchar(40) not null, entity_id varchar(60) null, details nvarchar(max) null, ip varchar(45) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_audit_log')
  create index ix_hr_audit_log on hr_audit_log(at desc);

if object_id('hr_setting') is null
  create table hr_setting (setting_key varchar(60) not null primary key, setting_value nvarchar(500) null, description nvarchar(300) null,
    updated_by varchar(50) null, updated_at datetime null);

if object_id('hr_event') is null
  create table hr_event (id bigint identity primary key, event_type varchar(60) not null, entity_type varchar(40) null,
    entity_id varchar(60) null, payload nvarchar(max) null, status varchar(20) not null default 'Pending', attempts int not null default 0,
    error nvarchar(500) null, created_by varchar(50) null, created_at datetime not null default getdate(), processed_at datetime null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_event_status')
  create index ix_hr_event_status on hr_event(status, id);

if object_id('hr_workflow') is null
  create table hr_workflow (id int identity primary key, code varchar(50) not null unique, name nvarchar(150) not null,
    description nvarchar(500) null, trigger_event varchar(60) not null, source nvarchar(500) null, conditions nvarchar(max) not null default '[]',
    actions nvarchar(max) not null default '[]', enabled bit not null default 1, reminder_hours int null, escalation_hours int null,
    retry_max int not null default 3, is_system bit not null default 0, updated_by varchar(50) null, updated_at datetime null,
    created_at datetime not null default getdate());

if object_id('hr_workflow_execution') is null
  create table hr_workflow_execution (id uniqueidentifier not null primary key default newid(), workflow_id int not null references hr_workflow(id),
    event_id bigint null, trigger_event varchar(60) not null, entity_type varchar(40) null, entity_id varchar(60) null,
    idempotency_key varchar(250) not null, status varchar(20) not null, attempt int not null default 1, started_at datetime not null default getdate(),
    finished_at datetime null, duration_ms int null, error nvarchar(1000) null, next_retry_at datetime null);
if col_length('hr_workflow_execution', 'payload') is null alter table hr_workflow_execution add payload nvarchar(max) null;  -- the record, for retries
if not exists (select 1 from sys.indexes where name = 'ux_hr_workflow_execution_key')
  create unique index ux_hr_workflow_execution_key on hr_workflow_execution(idempotency_key);
if not exists (select 1 from sys.indexes where name = 'ix_hr_workflow_execution')
  create index ix_hr_workflow_execution on hr_workflow_execution(workflow_id, started_at desc);

if object_id('hr_workflow_log') is null
  create table hr_workflow_log (id bigint identity primary key, execution_id uniqueidentifier not null, at datetime not null default getdate(),
    level varchar(10) not null, message nvarchar(1000) not null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_workflow_log')
  create index ix_hr_workflow_log on hr_workflow_log(execution_id, id);

if object_id('hr_job') is null
  create table hr_job (code varchar(50) not null primary key, name nvarchar(150) not null, description nvarchar(300) null,
    interval_minutes int not null, enabled bit not null default 1, last_run_at datetime null, last_status varchar(20) null,
    last_duration_ms int null, last_error nvarchar(1000) null, next_run_at datetime null, run_count int not null default 0,
    fail_count int not null default 0, locked_until datetime null, locked_by varchar(100) null);

if object_id('hr_job_run') is null
  create table hr_job_run (id bigint identity primary key, job_code varchar(50) not null, started_at datetime not null default getdate(),
    finished_at datetime null, status varchar(20) not null, duration_ms int null, result nvarchar(1000) null, error nvarchar(1000) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_job_run')
  create index ix_hr_job_run on hr_job_run(job_code, started_at desc);
GO

-- ------------------------------------------------------------------ seeds (only what is missing)
create or alter procedure usp_SeedHrmCore as
begin
  set nocount on;

  -- roles
  declare @roles table (code varchar(30), name nvarchar(100), description nvarchar(300));
  insert into @roles values
    ('SUPER_ADMIN', 'Super Admin', 'Everything, including roles and settings'),
    ('COMPANY_ADMIN', 'Company Admin', 'Everything in the company'),
    ('HR_MANAGER', 'HR Manager', 'All HR work, approvals, workflows and settings'),
    ('HR_EXECUTIVE', 'HR Executive', 'Day-to-day HR records: employees, documents, attendance, leave, onboarding, exit'),
    ('DEPT_MANAGER', 'Department Manager', 'His team: attendance, leave and exit approvals, reviews, requisitions'),
    ('TEAM_LEADER', 'Team Leader', 'His team: attendance and leave approvals, reviews'),
    ('RECRUITER', 'Recruiter', 'Requisitions, candidates, interviews, offers, onboarding'),
    ('PAYROLL_MANAGER', 'Accountant / Payroll Manager', 'Salary structures, payroll runs, payslips, statutory settings'),
    ('EMPLOYEE', 'Employee', 'Self service: own profile, attendance, leave, payslips, tasks'),
    ('AUDITOR', 'System Auditor', 'Read-only view and export of everything, audit log');
  insert into hr_role(code, name, description) select r.code, r.name, r.description from @roles r where not exists (select 1 from hr_role x where x.code = r.code);

  -- rights: role, module, "vceaxd" letters (view, create, edit, approve, export, delete)
  declare @p table (role_code varchar(30), module varchar(40), r varchar(6));
  declare @modules table (m varchar(40));
  insert into @modules values ('dashboard'), ('employees'), ('employee_sensitive'), ('documents'), ('recruitment'), ('onboarding'),
    ('attendance'), ('leave'), ('payroll'), ('performance'), ('training'), ('assets'), ('exit'), ('approvals'), ('workflows'),
    ('notifications'), ('reports'), ('settings'), ('roles'), ('audit');
  insert into @p select 'SUPER_ADMIN', m, 'vceaxd' from @modules;
  insert into @p select 'COMPANY_ADMIN', m, 'vceaxd' from @modules;
  insert into @p select 'HR_MANAGER', m, case when m in ('roles', 'audit') then 'v' else 'vceaxd' end from @modules;
  insert into @p select 'AUDITOR', m, 'vx' from @modules;
  insert into @p values
    ('HR_EXECUTIVE', 'dashboard', 'v'), ('HR_EXECUTIVE', 'employees', 'vcex'), ('HR_EXECUTIVE', 'documents', 'vcex'),
    ('HR_EXECUTIVE', 'recruitment', 'vcex'), ('HR_EXECUTIVE', 'onboarding', 'vcex'), ('HR_EXECUTIVE', 'attendance', 'vcex'),
    ('HR_EXECUTIVE', 'leave', 'vcex'), ('HR_EXECUTIVE', 'training', 'vcex'), ('HR_EXECUTIVE', 'assets', 'vcex'), ('HR_EXECUTIVE', 'exit', 'vcex'),
    ('HR_EXECUTIVE', 'approvals', 'v'), ('HR_EXECUTIVE', 'reports', 'vx'), ('HR_EXECUTIVE', 'notifications', 'v'),
    ('DEPT_MANAGER', 'dashboard', 'v'), ('DEPT_MANAGER', 'employees', 'v'), ('DEPT_MANAGER', 'attendance', 'vax'), ('DEPT_MANAGER', 'leave', 'vax'),
    ('DEPT_MANAGER', 'performance', 'vceax'), ('DEPT_MANAGER', 'training', 'vx'), ('DEPT_MANAGER', 'assets', 'v'), ('DEPT_MANAGER', 'exit', 'va'),
    ('DEPT_MANAGER', 'approvals', 'va'), ('DEPT_MANAGER', 'recruitment', 'vc'), ('DEPT_MANAGER', 'reports', 'vx'),
    ('TEAM_LEADER', 'dashboard', 'v'), ('TEAM_LEADER', 'employees', 'v'), ('TEAM_LEADER', 'attendance', 'va'), ('TEAM_LEADER', 'leave', 'va'),
    ('TEAM_LEADER', 'performance', 'vce'), ('TEAM_LEADER', 'approvals', 'va'),
    ('RECRUITER', 'dashboard', 'v'), ('RECRUITER', 'recruitment', 'vcex'), ('RECRUITER', 'onboarding', 'vce'), ('RECRUITER', 'documents', 'vc'),
    ('RECRUITER', 'reports', 'vx'),
    ('PAYROLL_MANAGER', 'dashboard', 'v'), ('PAYROLL_MANAGER', 'payroll', 'vceaxd'), ('PAYROLL_MANAGER', 'employee_sensitive', 've'),
    ('PAYROLL_MANAGER', 'employees', 'v'), ('PAYROLL_MANAGER', 'attendance', 'vx'), ('PAYROLL_MANAGER', 'leave', 'v'),
    ('PAYROLL_MANAGER', 'approvals', 'va'), ('PAYROLL_MANAGER', 'reports', 'vx');
  insert into hr_role_permission(role_code, module, can_view, can_create, can_edit, can_approve, can_export, can_delete)
  select p.role_code, p.module, case when charindex('v', p.r) > 0 then 1 else 0 end, case when charindex('c', p.r) > 0 then 1 else 0 end,
         case when charindex('e', p.r) > 0 then 1 else 0 end, case when charindex('a', p.r) > 0 then 1 else 0 end,
         case when charindex('x', p.r) > 0 then 1 else 0 end, case when charindex('d', p.r) > 0 then 1 else 0 end
    from @p p where not exists (select 1 from hr_role_permission x where x.role_code = p.role_code and x.module = p.module);

  -- document types
  declare @dt table (code varchar(30), name nvarchar(100), applies_to varchar(20), mandatory bit, has_expiry bit);
  insert into @dt values ('PHOTO', 'Photograph', 'employee', 1, 0), ('PAN', 'PAN card', 'employee', 1, 0), ('AADHAAR', 'Aadhaar card', 'employee', 1, 0),
    ('ADDRESS', 'Address proof', 'employee', 1, 0), ('BANK', 'Cancelled cheque / bank proof', 'employee', 1, 0),
    ('EDUCATION', 'Education certificate', 'employee', 0, 0), ('EXPERIENCE', 'Previous experience letter', 'employee', 0, 0),
    ('DL', 'Driving licence', 'employee', 0, 1), ('PASSPORT', 'Passport', 'employee', 0, 1), ('CONTRACT', 'Employment contract', 'employee', 0, 1),
    ('RESUME', 'Resume / CV', 'candidate', 1, 0), ('OTHER', 'Other document', 'employee', 0, 0);
  insert into hr_doc_type(code, name, applies_to, mandatory, has_expiry)
  select d.code, d.name, d.applies_to, d.mandatory, d.has_expiry from @dt d where not exists (select 1 from hr_doc_type x where x.code = d.code);

  -- notification templates ({{name}} placeholders are filled from the event)
  declare @t table (code varchar(50), name nvarchar(100), category varchar(40), subject nvarchar(200), body nvarchar(2000));
  insert into @t values
    ('APPROVAL_PENDING', 'Approval waiting', 'approvals', '{{title}} needs your approval', '{{requester}} sent {{title}} for your approval.'),
    ('APPROVAL_REMINDER', 'Approval reminder', 'approvals', 'Reminder: {{title}} is waiting for you', '{{title}} has been waiting since {{since}}.'),
    ('APPROVAL_ESCALATED', 'Approval escalated', 'approvals', 'Escalated: {{title}}', '{{title}} was not decided in time and is now with you.'),
    ('APPROVAL_DECIDED', 'Request decided', 'approvals', '{{title}}: {{decision}}', 'Your request {{title}} was {{decision}} by {{decidedBy}}. {{remarks}}'),
    ('TASK_ASSIGNED', 'Task assigned', 'tasks', 'New task: {{task}}', '{{task}} for {{employeeName}}, due {{due}}.'),
    ('TASK_REMINDER', 'Task overdue', 'tasks', 'Overdue task: {{task}}', '{{task}} for {{employeeName}} was due on {{due}}.'),
    ('EMPLOYEE_JOINED', 'New employee', 'employees', '{{employeeName}} joins on {{joiningDate}}', '{{employeeName}} ({{empcode}}) joins {{department}} on {{joiningDate}}, reporting to {{managerName}}.'),
    ('DOCUMENT_PENDING', 'Documents pending', 'documents', 'Documents pending for {{employeeName}}', 'Still to be uploaded: {{documents}}.'),
    ('DOCUMENT_EXPIRING', 'Document expiring', 'documents', '{{document}} of {{employeeName}} expires on {{expiry}}', 'Please get the {{document}} of {{employeeName}} renewed before {{expiry}}.'),
    ('PROBATION_ENDING', 'Probation ending', 'employees', 'Probation of {{employeeName}} ends on {{date}}', 'Please review and confirm {{employeeName}} ({{empcode}}) before {{date}}.'),
    ('CONTRACT_EXPIRING', 'Contract expiring', 'employees', 'Contract of {{employeeName}} ends on {{date}}', 'The contract of {{employeeName}} ({{empcode}}) ends on {{date}}: renew or plan the exit.'),
    ('EMPLOYEE_CHANGED', 'Employee change', 'employees', '{{employeeName}}: {{change}}', '{{change}} for {{employeeName}} with effect from {{date}}.'),
    ('JOB_FAILED', 'Automation failure', 'automation', 'Automation failed: {{job}}', '{{job}} failed: {{error}}');
  insert into hr_notification_template(code, name, category, subject, body, send_in_app, send_email)
  select t.code, t.name, t.category, t.subject, t.body, 1, 0 from @t t where not exists (select 1 from hr_notification_template x where x.code = t.code);

  -- system workflows (editable; conditions / actions are predefined types, see server/src/modules/hr/core/workflow.js)
  declare @w table (code varchar(50), name nvarchar(150), description nvarchar(500), trigger_event varchar(60), source nvarchar(500),
                    conditions nvarchar(max), actions nvarchar(max), reminder_hours int, escalation_hours int);
  insert into @w values
    ('EMPLOYEE_ONBOARD', 'New employee: onboarding tasks', 'When an employee is added: document collection and setup tasks, and the manager is told.',
      'employee.created', null, '[]',
      '[{"type":"create_task","title":"Collect and verify documents","assignee":"role:HR_EXECUTIVE","dueDays":3},{"type":"create_task","title":"Issue ID card and assets","assignee":"role:HR_EXECUTIVE","dueDays":1},{"type":"create_task","title":"Introduce to the team and assign work","assignee":"manager","dueDays":1},{"type":"notify","to":["manager","role:HR_MANAGER"],"template":"EMPLOYEE_JOINED"}]', null, null),
    ('DOCUMENTS_PENDING', 'Pending documents reminder', 'Every day: employees with mandatory documents missing are reminded, with HR.',
      'schedule.daily', '{"source":"documents.missing"}', '[]',
      '[{"type":"notify","to":["employee","role:HR_EXECUTIVE"],"template":"DOCUMENT_PENDING","once":"week"}]', null, null),
    ('DOCUMENT_EXPIRY', 'Document expiry alert', 'Every day: documents expiring within 30 days.',
      'schedule.daily', '{"source":"documents.expiring","days":30}', '[]',
      '[{"type":"notify","to":["employee","role:HR_EXECUTIVE"],"template":"DOCUMENT_EXPIRING"}]', null, null),
    ('PROBATION_ENDING', 'Probation ending', 'Every day: probation ending within 15 days: HR and the manager are told and a confirmation task is made.',
      'schedule.daily', '{"source":"probation.ending","days":15}', '[]',
      '[{"type":"notify","to":["manager","role:HR_MANAGER"],"template":"PROBATION_ENDING"},{"type":"create_task","title":"Probation review and confirmation","assignee":"manager","dueDays":7}]', null, null),
    ('CONTRACT_EXPIRING', 'Contract expiring', 'Every day: contracts ending within 30 days.',
      'schedule.daily', '{"source":"contract.ending","days":30}', '[]',
      '[{"type":"notify","to":["manager","role:HR_MANAGER"],"template":"CONTRACT_EXPIRING"},{"type":"create_task","title":"Renew contract or plan exit","assignee":"role:HR_MANAGER","dueDays":10}]', null, null),
    ('APPROVAL_FOLLOW_UP', 'Approval reminders and escalation', 'Every hour: approvals waiting longer than the reminder time are reminded; longer than the escalation time go to HR Manager.',
      'schedule.hourly', '{"source":"approvals.overdue"}', '[]', '[{"type":"remind_approvals","escalateTo":"role:HR_MANAGER"}]', 24, 72),
    ('TASK_FOLLOW_UP', 'Overdue task reminder', 'Every day: open tasks past their due date are reminded to the assignee.',
      'schedule.daily', '{"source":"tasks.overdue"}', '[]', '[{"type":"notify","to":["assignee"],"template":"TASK_REMINDER"}]', null, null),
    ('EMPLOYEE_CHANGED', 'Transfer / promotion / status change', 'When a transfer, promotion or status change is saved: the employee and HR are told.',
      'employee.changed', null, '[]', '[{"type":"notify","to":["employee","manager","role:HR_EXECUTIVE"],"template":"EMPLOYEE_CHANGED"}]', null, null);
  insert into hr_workflow(code, name, description, trigger_event, source, conditions, actions, reminder_hours, escalation_hours, is_system)
  select w.code, w.name, w.description, w.trigger_event, w.source, w.conditions, w.actions, w.reminder_hours, w.escalation_hours, 1
    from @w w where not exists (select 1 from hr_workflow x where x.code = w.code);

  -- scheduled jobs
  declare @j table (code varchar(50), name nvarchar(150), description nvarchar(300), interval_minutes int);
  insert into @j values
    ('EVENTS', 'Process events', 'Runs the workflows of new events (employee added, request submitted ...)', 1),
    ('HOURLY_RULES', 'Hourly rules', 'Workflows on the hourly schedule: approval reminders and escalation', 60),
    ('DAILY_RULES', 'Daily rules', 'Workflows on the daily schedule: probation, contracts, documents, overdue tasks', 1440),
    ('EMAIL', 'Send e-mails', 'Sends the queued notification e-mails (when e-mail is set up in HR Settings)', 2);
  insert into hr_job(code, name, description, interval_minutes, next_run_at)
  select j.code, j.name, j.description, j.interval_minutes, getdate() from @j j where not exists (select 1 from hr_job x where x.code = j.code);
  update x set name = j.name, description = j.description from hr_job x join @j j on j.code = x.code where x.name <> j.name or isnull(x.description, '') <> j.description;

  -- settings
  declare @s table (k varchar(60), v nvarchar(500), d nvarchar(300));
  insert into @s values
    ('employee.probation_months', '6', 'Probation length for new employees (months)'),
    ('employee.notice_days', '30', 'Notice period (days)'),
    ('employee.weekly_off', 'SUN', 'Weekly off day(s), comma list: SUN,SAT'),
    ('documents.max_kb', '2048', 'Largest file an employee document may be (KB)'),
    ('email.enabled', '0', 'Send notification e-mails (1 = yes)'),
    ('email.smtp_host', '', 'SMTP server'), ('email.smtp_port', '587', 'SMTP port'), ('email.smtp_secure', '0', 'SSL from the start (port 465) = 1'),
    ('email.smtp_user', '', 'SMTP login'), ('email.from', '', 'Sender address, e.g. HR <hr@company.com>');
  insert into hr_setting(setting_key, setting_value, description) select s.k, s.v, s.d from @s s where not exists (select 1 from hr_setting x where x.setting_key = s.k);
end
GO

exec usp_SeedHrmCore;
GO

-- ------------------------------------------------------------------ HRM menu (M009)
-- Self-service items (approval inbox, my tasks, notifications) are given to every employee login; the HR items follow the
-- employee's HR roles (HR Roles & Permissions keeps the menu rights in step). Admin sees everything.
create or alter procedure usp_ApplyHrmMenus as
begin
  set nocount on;
  if not exists (select 1 from MasterMenu where Menuid = 'M009')
    insert into MasterMenu(Menuid, MenuName, MenuUrl, ActiveStatus) values ('M009', 'HRM', '#', 'Y');
  declare @divs varchar(500) = isnull((select string_agg(rtrim(DivCode), ',') from DivisionMaster), 'DIV1001,DIV1002,DIV1003');

  declare @subs table (id varchar(10) primary key, name varchar(100), url varchar(200));
  insert into @subs values
    ('S300', 'HR Dashboard', 'HRM/Dashboard.aspx'),
    ('S301', 'Employees', '#'),
    ('S311', 'Approvals & Tasks', '#'),
    ('S312', 'Automation', '#'),
    ('S313', 'HR Settings', '#');
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select 'M009', s.id, s.name, s.url, 'Y', @divs from @subs s where not exists (select 1 from SubMenu x where x.SubMenuid = s.id);

  declare @items table (id varchar(10) primary key, sub varchar(10), name varchar(100), url varchar(200), self bit);
  insert into @items values
    ('SH0101', 'S301', 'Employee Directory', 'HRM/Employees.aspx', 0),
    ('SH0102', 'S301', 'Employee Documents', 'HRM/Documents.aspx', 0),
    ('SH1101', 'S311', 'Approval Inbox', 'HRM/Approvals.aspx', 1),
    ('SH1102', 'S311', 'My Tasks', 'HRM/Tasks.aspx', 1),
    ('SH1103', 'S311', 'Notifications', 'HRM/Notifications.aspx', 1),
    ('SH1201', 'S312', 'Workflows', 'HRM/Workflows.aspx', 0),
    ('SH1202', 'S312', 'Automation Monitor', 'HRM/Automation_Monitor.aspx', 0),
    ('SH1203', 'S312', 'Notification Templates', 'HRM/Notification_Templates.aspx', 0),
    ('SH1301', 'S313', 'HR Roles & Permissions', 'HRM/Roles.aspx', 0),
    ('SH1302', 'S313', 'HR Settings', 'HRM/Settings.aspx', 0),
    ('SH1303', 'S313', 'Document Types', 'HRM/Document_Types.aspx', 0),
    ('SH1304', 'S313', 'Audit Log', 'HRM/Audit_Log.aspx', 0);
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M009', i.sub, i.name, i.url, 'Y', @divs from @items i where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id);

  -- self service for every employee login
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  select u.user_id, 'M009', i.sub, i.id, 'Y'
    from users u cross join @items i
   where i.self = 1 and isnull(u.user_type, '') = 'employee' and ltrim(rtrim(u.user_id)) <> 'admin'
     and not exists (select 1 from Employee_Permission x where x.Employeeid = u.user_id and x.Sub_SubMenuid = i.id);
end
GO

exec usp_ApplyHrmMenus;
GO
