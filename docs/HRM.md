# HRM — Human Resource Management

Built into the same app (React + Ant Design, Node/Express, SQL Server). No AI anywhere: everything runs on fixed rules,
workflows, scheduled jobs, calculations, validations and approvals.

| Where | What |
|---|---|
| `server/db/dev/52-hrm-core.sql` | HRM tables, the 10 roles and their rights, templates, system workflows, jobs, settings, HRM menu (M009) |
| `server/db/dev/55-hrm-recruitment.sql` | requisitions, candidates, interviews, offers, onboarding checklists and onboardings |
| `server/db/dev/54-hrm-payroll.sql` | salary components / structures / employee salaries, loans, payroll runs, lines, adjustments, statutory settings |
| `server/db/dev/53-hrm-attendance-leave.sql` | shifts, holidays, punches, daily attendance, month lock, regularization, leave types / balances / ledger / applications |
| `server/src/modules/hr/core/` | access (roles, rights, team scope), approvals, tasks, notifications, e-mail, workflow engine, scheduler |
| `server/src/modules/hr/*.service.js` | employees (HR profile, changes, documents), administration (roles, settings, workflows, monitor, dashboard) |
| `client/src/pages/hr/` | HRM screens; the bell in the header (`NotificationBell.jsx`) |

## Phases

1. **Foundation (done)** — roles & rights (server-checked; the HRM menu follows the roles), employee HR profile
   (manager, status, probation, contract, bank / statutory masked without the right), transfers / promotions / manager /
   status changes with approval, change history, documents (type checked by content, verification, expiry), notification
   centre (bell, unread count, templates, preferences, e-mail queue), approval inbox (multi-step chains, reminders,
   escalation), tasks, workflow engine (events + schedules, predefined actions only, idempotent, retries, logs),
   scheduler (DB lock, run history), automation monitor, HR dashboard, audit log, HR settings.
2. **Attendance & leave (done)** — check in / out from the app (optional office-network rule), every day worked out from
   the punches against the shift (late, early out, work, overtime, half day, missing punch, absent, holiday, weekly off,
   leave, on duty), HR corrections, regularization with approval, month lock (refused while anything is pending) that
   payroll will read, shifts, holidays per branch; leave types with policies (paid / unpaid, yearly or monthly credit,
   pro-rata for joiners, carry forward / lapse, notice, max per request, half days, sandwich, document after N days,
   approval chain), balances kept as a ledger (credits never run twice), live check before applying, cancel gives the
   days back, team calendar, HR adjustments.
3. **Payroll (done)** — salary components and structures (fixed / % of gross or of a component / balance), employee
   salaries with revision history (each approved before it applies), statutory rules as settings (PF with ceiling,
   ESI with gross limit, professional tax slabs with February, TDS projected on yearly slabs with standard deduction,
   rebate and cess, or a fixed monthly TDS), loans and advances (approval, payout recorded, EMI recovered by payroll),
   the monthly run from the LOCKED attendance (days paid, LOP), adjustments, holds, Draft → approval → Finalized,
   payslips (print / PDF), salary register, PF / ESI / PT / TDS sheet, bank transfer list. Nothing transfers money:
   payments are only recorded with their bank reference.
4. **Recruitment & onboarding (done)** — job requisitions (approved before they open, positions, budget, hiring manager),
   candidates (duplicate check, resume and documents, stages Applied → Screening → Shortlisted → Interview → Offer →
   Hired, pipeline view, reject / withdraw / hold), interview rounds (clash check, the interviewer is told, reminders,
   feedback with rating and recommendation in My Interviews), offers (budget check, approval, sent / accepted / declined,
   expiry, offer letter print), hiring an accepted candidate into the Employee Master with the offered salary, probation
   and manager, onboarding checklists (tasks for HR / manager / new employee / payroll / admin, due from the joining date)
   that complete by themselves; an employee added in the Employee Master gets the checklist by the EMPLOYEE_ONBOARD
   workflow (action start_onboarding).
5. Performance, training, assets ·
6. Exit, letters, HR reports, role dashboards.

## Rules worth knowing

* **Rights** are checked on the server for every call (`core/access.js`); the screens only hide buttons.
  Admin = Super Admin. Every employee login has self service. Managers / team leaders see their team
  (direct and indirect reports).
* **Workflows** can only use the actions listed in `core/workflow.js` (notify, create task, set an allowed field,
  remind / escalate approvals). Nothing typed into a workflow is run as code.
* **Idempotency**: an execution key (workflow + event / record + day) means nothing runs twice; notifications and
  tasks carry their own keys too.
* **Jobs** (`hr_job`) run inside the API every 30 s check, one process at a time (database lock). `HR_SCHEDULER=0` turns
  them off.
* **E-mail**: switch on in HR Settings; the SMTP password is the server setting `HR_SMTP_PASSWORD` (never stored in the
  database); needs `npm install nodemailer` in `server/`. Without it the in-app notifications still work.
* **Secrets** never reach the audit log or workflow logs (bank, account, Aadhaar, passwords, tokens are stripped).
