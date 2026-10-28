-- HRM phase 4: recruitment and onboarding. Job requisitions (approved before they open), candidates and their stages,
-- interview rounds with feedback, offers (approved, then sent / accepted / declined), hiring into the Employee Master,
-- onboarding checklists (templates of tasks relative to the joining date) run as HR tasks. Idempotent: safe to run again.
set quoted_identifier on;
set ansi_nulls on;
GO

if object_id('hr_requisition') is null
  create table hr_requisition (id int identity primary key, title nvarchar(150) not null, department varchar(20) null, designation varchar(20) null,
    branch varchar(20) null, positions int not null default 1, filled int not null default 0, employment_type varchar(20) not null default 'Permanent',
    min_exp decimal(4,1) null, max_exp decimal(4,1) null, budget_ctc decimal(14,2) null, priority varchar(10) not null default 'Normal',
    target_date date null, reason nvarchar(500) null, description nvarchar(max) null, skills nvarchar(500) null,
    hiring_manager varchar(20) null, recruiter varchar(20) null,
    status varchar(12) not null default 'Pending',      -- Pending, Open, On hold, Filled, Closed, Rejected, Cancelled
    requested_by varchar(50) null, requested_at datetime not null default getdate(), decided_by varchar(50) null, decided_at datetime null,
    remarks nvarchar(500) null, updated_by varchar(50) null, updated_at datetime null);

if object_id('hr_candidate') is null
  create table hr_candidate (id int identity primary key, requisition_id int null, name nvarchar(150) not null, email varchar(100) null,
    mobile varchar(15) null, gender varchar(10) null, dob date null, address nvarchar(500) null, location nvarchar(100) null,
    qualification nvarchar(150) null, experience_years decimal(4,1) null, current_company nvarchar(150) null, current_designation nvarchar(100) null,
    current_ctc decimal(14,2) null, expected_ctc decimal(14,2) null, notice_days int null, skills nvarchar(500) null,
    source varchar(30) not null default 'Direct', referred_by varchar(20) null,
    stage varchar(20) not null default 'Applied',       -- Applied, Screening, Shortlisted, Interview, Offer, Hired
    status varchar(12) not null default 'Active',       -- Active, On hold, Hired, Rejected, Withdrawn
    rejection_reason nvarchar(300) null, rating decimal(3,1) null, notes nvarchar(2000) null, empcode varchar(20) null,
    created_by varchar(50) null, created_at datetime not null default getdate(), updated_by varchar(50) null, updated_at datetime null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_candidate_req')
  create index ix_hr_candidate_req on hr_candidate(requisition_id, status, stage);

if object_id('hr_candidate_log') is null
  create table hr_candidate_log (id int identity primary key, candidate_id int not null references hr_candidate(id), action varchar(30) not null,
    from_value nvarchar(60) null, to_value nvarchar(60) null, remarks nvarchar(500) null, by_user varchar(50) null, at datetime not null default getdate());

if object_id('hr_interview') is null
  create table hr_interview (id int identity primary key, candidate_id int not null references hr_candidate(id), round_no int not null default 1,
    round_name nvarchar(60) not null, scheduled_at datetime not null, duration_minutes int not null default 45, mode varchar(12) not null default 'In person',
    place nvarchar(300) null, interviewer varchar(20) not null, status varchar(12) not null default 'Scheduled',   -- Scheduled, Completed, Cancelled, No show
    rating int null, recommendation varchar(12) null, feedback nvarchar(2000) null, feedback_at datetime null,
    created_by varchar(50) null, created_at datetime not null default getdate(), remarks nvarchar(300) null);
if not exists (select 1 from sys.indexes where name = 'ix_hr_interview_who')
  create index ix_hr_interview_who on hr_interview(interviewer, status, scheduled_at);

if object_id('hr_offer') is null
  create table hr_offer (id int identity primary key, candidate_id int not null references hr_candidate(id), requisition_id int null,
    designation varchar(20) null, department varchar(20) null, branch varchar(20) null, reporting_manager varchar(20) null, joining_date date not null,
    structure_code varchar(20) null, monthly_gross decimal(12,2) not null, annual_ctc decimal(14,2) not null default 0, probation_months int null,
    valid_until date not null, terms nvarchar(2000) null,
    status varchar(12) not null default 'Pending',      -- Pending, Approved, Rejected, Sent, Accepted, Declined, Expired, Withdrawn
    created_by varchar(50) null, created_at datetime not null default getdate(), decided_by varchar(50) null, decided_at datetime null,
    sent_at datetime null, responded_at datetime null, response_remarks nvarchar(500) null);

if object_id('hr_onboarding_template') is null
  create table hr_onboarding_template (code varchar(20) not null primary key, name nvarchar(100) not null, description nvarchar(300) null,
    active bit not null default 1, updated_by varchar(50) null, updated_at datetime null);
if object_id('hr_onboarding_template_item') is null
  create table hr_onboarding_template_item (id int identity primary key, template_code varchar(20) not null references hr_onboarding_template(code),
    title nvarchar(200) not null, description nvarchar(500) null, assignee varchar(40) not null, due_offset_days int not null default 0,
    sort_order int not null default 100);
if object_id('hr_onboarding') is null
  create table hr_onboarding (id int identity primary key, empcode varchar(20) not null, candidate_id int null, template_code varchar(20) not null,
    joining_date date not null, status varchar(12) not null default 'In progress',   -- In progress, Completed, Cancelled
    started_by varchar(50) null, started_at datetime not null default getdate(), completed_at datetime null, remarks nvarchar(300) null);
if not exists (select 1 from sys.indexes where name = 'ux_hr_onboarding_active')
  create unique index ux_hr_onboarding_active on hr_onboarding(empcode) where status = 'In progress';
GO

create or alter procedure usp_SeedHrmRecruitment as
begin
  set nocount on;

  if not exists (select 1 from hr_onboarding_template where code = 'STANDARD')
  begin
    insert into hr_onboarding_template(code, name, description) values ('STANDARD', 'Standard joining', 'Everything for a new employee from before joining to the first month');
    insert into hr_onboarding_template_item(template_code, title, description, assignee, due_offset_days, sort_order) values
      ('STANDARD', 'Prepare the joining kit and appointment papers', 'Offer / appointment letter, policy handbook, joining forms', 'role:HR_EXECUTIVE', -2, 10),
      ('STANDARD', 'Arrange workstation, laptop and tools', null, 'role:HR_EXECUTIVE', -1, 20),
      ('STANDARD', 'Create the system login and e-mail', 'User Master: login with the right menus; HRM roles if needed', 'admin', 0, 30),
      ('STANDARD', 'Collect and verify joining documents', 'PAN, Aadhaar, address proof, bank proof, photographs, certificates', 'role:HR_EXECUTIVE', 0, 40),
      ('STANDARD', 'Issue ID card and assets', null, 'role:HR_EXECUTIVE', 0, 50),
      ('STANDARD', 'Complete your profile and upload your documents', 'HRM -> Employees -> your profile: personal, bank, emergency contact, documents', 'employee', 2, 60),
      ('STANDARD', 'Induction: company, policies and HR orientation', null, 'role:HR_EXECUTIVE', 1, 70),
      ('STANDARD', 'Introduce to the team and assign the first work', null, 'manager', 1, 80),
      ('STANDARD', 'Set the salary and check the bank details for payroll', null, 'role:PAYROLL_MANAGER', 5, 90),
      ('STANDARD', 'First-month check-in with the new employee', null, 'manager', 30, 100);
  end

  if not exists (select 1 from hr_doc_type where code = 'OFFER')
    insert into hr_doc_type(code, name, applies_to, mandatory, has_expiry) values ('OFFER', 'Signed offer letter', 'candidate', 0, 0);

  declare @t table (code varchar(50), name nvarchar(100), category varchar(40), subject nvarchar(200), body nvarchar(2000));
  insert into @t values
    ('REQUISITION_OPEN', 'Job opening approved', 'recruitment', 'Job opening approved: {{title}}', '{{positions}} position(s). Add candidates in Recruitment -> Candidates.'),
    ('INTERVIEW_SCHEDULED', 'Interview scheduled', 'recruitment', 'Interview: {{candidate}} on {{when}}', '{{round}} for {{position}} ({{mode}} {{place}}). Give your feedback after the interview in My Interviews.'),
    ('INTERVIEW_REMINDER', 'Interview reminder', 'recruitment', 'Reminder: interview with {{candidate}} at {{when}}', '{{round}} for {{position}} ({{mode}} {{place}}).'),
    ('INTERVIEW_FEEDBACK_DUE', 'Interview feedback due', 'recruitment', 'Feedback due: {{candidate}}', 'Your {{round}} interview on {{when}} has no feedback yet. Open My Interviews.'),
    ('OFFER_ACCEPTED', 'Offer accepted', 'recruitment', '{{candidate}} accepted the offer', 'Joining on {{joiningDate}} as {{position}}. Hire the candidate to start the onboarding.'),
    ('ONBOARDING_STARTED', 'Onboarding started', 'onboarding', 'Welcome {{employeeName}}: onboarding started', 'Joining on {{joiningDate}}. {{tasks}} onboarding task(s) are assigned; see Tasks.');
  insert into hr_notification_template(code, name, category, subject, body, send_in_app, send_email)
  select t.code, t.name, t.category, t.subject, t.body, 1, 0 from @t t where not exists (select 1 from hr_notification_template x where x.code = t.code);

  declare @w table (code varchar(50), name nvarchar(150), description nvarchar(500), trigger_event varchar(60), source nvarchar(500), actions nvarchar(max));
  insert into @w values
    ('INTERVIEW_REMINDER', 'Interview reminder', 'Every hour: interviews in the next 24 hours are reminded to the interviewer (once).',
      'schedule.hourly', '{"source":"interviews.upcoming"}', '[{"type":"notify","to":["employee"],"template":"INTERVIEW_REMINDER","once":"ever"}]'),
    ('INTERVIEW_FEEDBACK_DUE', 'Interview feedback due', 'Every day: interviews held without feedback are reminded to the interviewer.',
      'schedule.daily', '{"source":"interviews.feedback_due"}', '[{"type":"notify","to":["employee"],"template":"INTERVIEW_FEEDBACK_DUE","once":"day"}]'),
    ('OFFER_ACCEPTED_TELL', 'Offer accepted: tell HR', 'When a candidate accepts an offer, HR is told to hire and onboard.',
      'offer.accepted', null, '[{"type":"notify","to":["role:HR_MANAGER","role:HR_EXECUTIVE"],"template":"OFFER_ACCEPTED"}]'),
    ('ONBOARDING_WELCOME', 'Onboarding started: welcome', 'When an onboarding starts, the new employee and the manager are told.',
      'onboarding.started', null, '[{"type":"notify","to":["employee","manager"],"template":"ONBOARDING_STARTED"}]');
  insert into hr_workflow(code, name, description, trigger_event, source, conditions, actions, is_system)
  select w.code, w.name, w.description, w.trigger_event, w.source, '[]', w.actions, 1 from @w w where not exists (select 1 from hr_workflow x where x.code = w.code);

  -- the phase 1 joining workflow made three loose tasks; now it starts the onboarding checklist (left alone if changed by the user)
  update hr_workflow
     set actions = '[{"type":"start_onboarding","template":"STANDARD"},{"type":"notify","to":["manager","role:HR_MANAGER"],"template":"EMPLOYEE_JOINED"}]',
         description = 'When an employee is added: the onboarding checklist starts (tasks for HR, the manager and the employee) and the manager is told.'
   where code = 'EMPLOYEE_ONBOARD' and actions like '%"Collect and verify documents"%' and actions like '%"Issue ID card and assets"%' and actions not like '%start_onboarding%';

  declare @s table (k varchar(60), v nvarchar(500), d nvarchar(300));
  insert into @s values
    ('recruitment.requisition_chain', 'role:HR_MANAGER', 'Who approves a job requisition (comma list)'),
    ('recruitment.offer_chain', 'role:HR_MANAGER', 'Who approves an offer before it is sent'),
    ('recruitment.offer_validity_days', '7', 'Days an offer stays open'),
    ('onboarding.default_template', 'STANDARD', 'Checklist used when an onboarding starts by itself');
  insert into hr_setting(setting_key, setting_value, description) select s.k, s.v, s.d from @s s where not exists (select 1 from hr_setting x where x.setting_key = s.k);
end
GO

exec usp_SeedHrmRecruitment;
GO

-- HRM menu: Recruitment (S305) and Onboarding (S306)
create or alter procedure usp_ApplyHrmMenusPhase4 as
begin
  set nocount on;
  if not exists (select 1 from MasterMenu where Menuid = 'M009') return;
  declare @divs varchar(500) = isnull((select string_agg(rtrim(DivCode), ',') from DivisionMaster), 'DIV1001,DIV1002,DIV1003');
  declare @subs table (id varchar(10) primary key, name varchar(100));
  insert into @subs values ('S305', 'Recruitment'), ('S306', 'Onboarding');
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select 'M009', s.id, s.name, '#', 'Y', @divs from @subs s where not exists (select 1 from SubMenu x where x.SubMenuid = s.id);
  declare @items table (id varchar(10) primary key, sub varchar(10), name varchar(100), url varchar(200), self bit);
  insert into @items values
    ('SH0501', 'S305', 'Job Requisitions', 'HRM/Job_Requisitions.aspx', 0),
    ('SH0502', 'S305', 'Candidates', 'HRM/Candidates.aspx', 0),
    ('SH0503', 'S305', 'Offers', 'HRM/Offers.aspx', 0),
    ('SH0504', 'S305', 'My Interviews', 'HRM/My_Interviews.aspx', 1),
    ('SH0601', 'S306', 'Onboarding', 'HRM/Onboarding.aspx', 0),
    ('SH0602', 'S306', 'Onboarding Checklists', 'HRM/Onboarding_Checklists.aspx', 0);
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M009', i.sub, i.name, i.url, 'Y', @divs from @items i where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id);
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  select u.user_id, 'M009', i.sub, i.id, 'Y' from users u cross join @items i
   where i.self = 1 and isnull(u.user_type, '') = 'employee' and ltrim(rtrim(u.user_id)) <> 'admin'
     and not exists (select 1 from Employee_Permission x where x.Employeeid = u.user_id and x.Sub_SubMenuid = i.id);
end
GO

exec usp_ApplyHrmMenusPhase4;
GO
