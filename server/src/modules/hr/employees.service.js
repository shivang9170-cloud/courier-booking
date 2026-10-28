// HRM employees: the HR profile kept beside employee_master (hr_employee), the directory, transfers / promotions /
// manager and status changes (applied at once by a user with the approve right, otherwise sent to HR Manager for approval),
// the history of every change, and the employee documents (upload, verify, expiry, soft delete).
// Bank account, PAN, UAN, ESI and Aadhaar are shown only to the employee himself and to users with the
// "salary, bank and ID details" right; everybody else sees them masked.
import { query, sql, withTransaction } from '../../db/index.js';
import { badRequest, forbidden, notFound } from '../../middleware/errors.js';
import { s } from '../../utils/values.js';
import { assertCan, assertSees, can, hrAccess, scopeOf, scopeSql } from './core/access.js';
import { audit, emitEvent, employeeInfo, setting } from './core/common.js';
import { onApproval, requestApproval } from './core/approvals.js';

const STATUSES = ['Active', 'Probation', 'Confirmed', 'Contract', 'Notice', 'Exited'];
const TYPES = ['Permanent', 'Contract', 'Probation', 'Intern', 'Consultant'];
export const EMPLOYMENT = { statuses: STATUSES, types: TYPES };
const SENSITIVE = ['bank_account', 'bank_ifsc', 'bank_name', 'pan', 'uan', 'esi_no', 'aadhaar_last4'];
const mask = (v) => { const t = s(v); return t ? `${'•'.repeat(Math.max(0, t.length - 4))}${t.slice(-4)}` : ''; };
const d10 = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');

/** make sure an employee has an HR profile (filled from the employee master); returns nothing */
export async function ensureProfile(empcode, { tx } = {}) {
  const months = Number(await setting('employee.probation_months', '6')) || 0;
  await query(
    `insert into hr_employee(empcode, reporting_manager, joining_date, pan, probation_months, probation_end, employment_status, notice_days, weekly_off)
     select e.empcode, nullif(e.vc_Report_To, ''), try_cast(e.dateofjoining as date), nullif(e.vc_PAN_No, ''), @m,
            case when @m > 0 then dateadd(month, @m, try_cast(e.dateofjoining as date)) end,
            case when isnull(e.IsActive, 1) = 0 then 'Exited'
                 when @m > 0 and dateadd(month, @m, try_cast(e.dateofjoining as date)) > cast(getdate() as date) then 'Probation' else 'Active' end,
            @n, @w
       from employee_master e where e.empcode = @e and not exists (select 1 from hr_employee h where h.empcode = e.empcode)`,
    { e: s(empcode), m: months, n: Number(await setting('employee.notice_days', '30')) || 30, w: await setting('employee.weekly_off', 'SUN') }, { tx });
}

/** every employee gets a profile (directory, first use on a database with old employees) */
async function ensureAllProfiles() {
  const missing = await query('select e.empcode from employee_master e where not exists (select 1 from hr_employee h where h.empcode = e.empcode)');
  for (const m of missing) await ensureProfile(s(m.empcode));
}

const BASE = `select e.empid, e.empcode, e.empname, e.mobileno, e.EmailId as email, e.branch, b.branch_name, e.Department as department_code,
    d.DepartmentName as department, e.emptype as designation_code, t.emp_type_name as designation, isnull(e.IsActive, 1) as active,
    e.dt_DOB_Date as dob, e.vc_Gender as gender, e.presentaddress, m.empname as manager_name,
    h.reporting_manager, h.employment_status, h.employee_type, h.joining_date, h.probation_months, h.probation_end, h.confirmed_on, h.contract_end,
    h.notice_days, h.shift_code, h.weekly_off, h.work_email, h.personal_email, h.bank_name, h.bank_account, h.bank_ifsc, h.pan, h.uan, h.esi_no,
    h.aadhaar_last4, h.emergency_name, h.emergency_relation, h.emergency_phone, h.exit_date
  from employee_master e
  left join hr_employee h on h.empcode = e.empcode
  left join branch_master b on b.branch_code = e.branch
  left join HeadOfficeDepartmentMaster d on d.DepartmentCode = e.Department
  left join emp_type_master t on t.emp_type_code = e.emptype
  left join employee_master m on m.empcode = coalesce(nullif(h.reporting_manager, ''), nullif(e.vc_Report_To, ''))`;

function shape(r, { sensitive = false } = {}) {
  const out = {
    empcode: s(r.empcode), name: s(r.empname), mobile: s(r.mobileno), email: s(r.email), branch: s(r.branch), branchName: s(r.branch_name),
    departmentCode: s(r.department_code), department: s(r.department) || s(r.department_code), designationCode: s(r.designation_code),
    designation: s(r.designation) || s(r.designation_code), active: !!r.active, gender: s(r.gender), dob: d10(r.dob), address: s(r.presentaddress),
    reportingManager: s(r.reporting_manager), managerName: s(r.manager_name), employmentStatus: s(r.employment_status) || 'Active',
    employeeType: s(r.employee_type) || 'Permanent', joiningDate: d10(r.joining_date), probationMonths: r.probation_months ?? null,
    probationEnd: d10(r.probation_end), confirmedOn: d10(r.confirmed_on), contractEnd: d10(r.contract_end), noticeDays: r.notice_days ?? null,
    shiftCode: s(r.shift_code), weeklyOff: s(r.weekly_off), workEmail: s(r.work_email), personalEmail: s(r.personal_email),
    emergencyName: s(r.emergency_name), emergencyRelation: s(r.emergency_relation), emergencyPhone: s(r.emergency_phone), exitDate: d10(r.exit_date),
  };
  const sens = { bankName: s(r.bank_name), bankAccount: s(r.bank_account), bankIfsc: s(r.bank_ifsc), pan: s(r.pan), uan: s(r.uan), esiNo: s(r.esi_no), aadhaarLast4: s(r.aadhaar_last4) };
  out.sensitiveVisible = sensitive;
  Object.assign(out, sensitive ? sens : Object.fromEntries(Object.entries(sens).map(([k, v]) => [k, k === 'bankName' ? v : mask(v)])));
  return out;
}

export async function directory(user, { q = '', status = '', department = '', branch = '', manager = '' } = {}) {
  await ensureAllProfiles();
  const scope = await scopeOf(user, 'employees');
  const params = { q: `%${s(q)}%`, st: s(status), dp: s(department), br: s(branch), mg: s(manager) };
  const rows = await query(
    `${BASE} where ${scopeSql(scope, 'e.empcode', params)}
       and (@q = '%%' or e.empname like @q or e.empcode like @q or e.mobileno like @q)
       and (@st = '' or isnull(h.employment_status, 'Active') = @st) and (@dp = '' or e.Department = @dp) and (@br = '' or e.branch = @br)
       and (@mg = '' or coalesce(nullif(h.reporting_manager, ''), nullif(e.vc_Report_To, '')) = @mg)
     order by e.empname`, params);
  return rows.map((r) => shape(r));
}

export async function profile(user, empcode) {
  const scope = await assertSees(user, 'employees', empcode);
  await ensureProfile(empcode);
  const [r] = await query(`${BASE} where e.empcode = @e`, { e: s(empcode) });
  if (!r) throw notFound('Employee not found');
  const self = scope.acc.empcode === s(empcode);
  const out = shape(r, { sensitive: self || can(scope.acc, 'employee_sensitive', 'view') });
  out.canEdit = can(scope.acc, 'employees', 'edit');
  out.canEditSensitive = can(scope.acc, 'employee_sensitive', 'edit');
  out.canApprove = can(scope.acc, 'employees', 'approve');
  out.self = self;
  return out;
}

const FIELD_COLUMNS = {
  employeeType: 'employee_type', joiningDate: 'joining_date', probationMonths: 'probation_months', probationEnd: 'probation_end',
  confirmedOn: 'confirmed_on', contractEnd: 'contract_end', noticeDays: 'notice_days', shiftCode: 'shift_code', weeklyOff: 'weekly_off',
  workEmail: 'work_email', personalEmail: 'personal_email', emergencyName: 'emergency_name', emergencyRelation: 'emergency_relation',
  emergencyPhone: 'emergency_phone', bankName: 'bank_name', bankAccount: 'bank_account', bankIfsc: 'bank_ifsc', pan: 'pan', uan: 'uan',
  esiNo: 'esi_no', aadhaarLast4: 'aadhaar_last4',
};
/** what an employee may change in his own profile */
const SELF_FIELDS = new Set(['personalEmail', 'emergencyName', 'emergencyRelation', 'emergencyPhone']);

/** save HR profile fields; every change is kept in the history (sensitive values masked there) */
export async function updateProfile(user, empcode, body) {
  const scope = await assertSees(user, 'employees', empcode);
  const acc = scope.acc;
  const self = acc.empcode === s(empcode);
  const fields = Object.keys(body).filter((k) => FIELD_COLUMNS[k]);
  for (const f of fields) {
    const sensitive = SENSITIVE.includes(FIELD_COLUMNS[f]);
    const ok = sensitive ? can(acc, 'employee_sensitive', 'edit') : can(acc, 'employees', 'edit') || (self && SELF_FIELDS.has(f));
    if (!ok) throw forbidden(`You cannot change ${f}`);
  }
  if (!fields.length) throw badRequest('Nothing to save');
  await ensureProfile(empcode);
  return withTransaction(async (tx) => {
    const [cur] = await query('select * from hr_employee with (updlock) where empcode = @e', { e: s(empcode) }, { tx });
    const sets = [];
    const params = { e: s(empcode), u: s(user.userId) };
    for (const [i, f] of fields.entries()) {
      const col = FIELD_COLUMNS[f];
      const before = cur[col] instanceof Date ? d10(cur[col]) : s(cur[col]);
      const after = body[f] === null || body[f] === undefined ? '' : String(body[f]);
      if (before === after) continue;
      sets.push(`${col} = @v${i}`);
      params[`v${i}`] = after === '' ? null : after;
      const sens = SENSITIVE.includes(col);
      await query(`insert into hr_employee_history(empcode, kind, field, old_value, new_value, effective_date, changed_by)
                   values (@e, 'profile', @f, @o, @n, cast(getdate() as date), @u)`,
        { e: s(empcode), f, o: sens ? mask(before) : before.slice(0, 400), n: sens ? mask(after) : after.slice(0, 400), u: s(user.userId) }, { tx });
    }
    if (sets.length) {
      await query(`update hr_employee set ${sets.join(', ')}, updated_by = @u, updated_at = getdate() where empcode = @e`, params, { tx });
      await audit(user, 'update', 'employee_profile', empcode, { fields: fields.filter((f) => !SENSITIVE.includes(FIELD_COLUMNS[f])) }, { tx });
    }
    return { changed: sets.length };
  }).then(async (r) => ({ ...r, profile: await profile(user, empcode) }));
}

// ------------------------------------------------------------------ lifecycle (transfer, promotion, manager, status)
const KINDS = {
  transfer: 'Transfer', promotion: 'Promotion / designation change', manager: 'Reporting manager change', status: 'Employment status change',
};

async function describeChange(c, { tx }) {
  const bits = [];
  if (c.branch) { const [b] = await query('select branch_name from branch_master where branch_code = @b', { b: c.branch }, { tx }); bits.push(`branch ${s(b?.branch_name) || c.branch}`); }
  if (c.department) { const [d] = await query('select DepartmentName from HeadOfficeDepartmentMaster where DepartmentCode = @d', { d: c.department }, { tx }); bits.push(`department ${s(d?.DepartmentName) || c.department}`); }
  if (c.designation) { const [t] = await query('select emp_type_name from emp_type_master where emp_type_code = @t', { t: c.designation }, { tx }); bits.push(`designation ${s(t?.emp_type_name) || c.designation}`); }
  if (c.manager) { const m = (await employeeInfo([c.manager], { tx })).get(c.manager); bits.push(`manager ${m?.name ?? c.manager}`); }
  if (c.status) bits.push(`status ${c.status}`);
  return `${KINDS[c.kind]}: ${bits.join(', ')}`;
}

/** apply an approved change to employee_master / hr_employee, keep the history, raise employee.changed */
async function applyChange(empcode, c, by, { tx }) {
  const [e] = await query('select branch, Department, emptype, vc_Report_To from employee_master where empcode = @e', { e: empcode }, { tx });
  const [h] = await query('select reporting_manager, employment_status from hr_employee where empcode = @e', { e: empcode }, { tx });
  const hist = async (field, oldV, newV) => query(
    `insert into hr_employee_history(empcode, kind, field, old_value, new_value, effective_date, reason, changed_by)
     values (@e, @k, @f, @o, @n, @d, @r, @u)`, { e: empcode, k: c.kind, f: field, o: s(oldV), n: s(newV), d: c.effectiveDate || null, r: c.reason || null, u: by }, { tx });
  if (c.branch && c.branch !== s(e.branch)) { await query('update employee_master set branch = @v where empcode = @e', { v: c.branch, e: empcode }, { tx }); await hist('branch', e.branch, c.branch); }
  if (c.department && c.department !== s(e.Department)) { await query('update employee_master set Department = @v where empcode = @e', { v: c.department, e: empcode }, { tx }); await hist('department', e.Department, c.department); }
  if (c.designation && c.designation !== s(e.emptype)) { await query('update employee_master set emptype = @v where empcode = @e', { v: c.designation, e: empcode }, { tx }); await hist('designation', e.emptype, c.designation); }
  if (c.manager && c.manager !== s(h?.reporting_manager)) {
    await query('update employee_master set vc_Report_To = @v where empcode = @e; update hr_employee set reporting_manager = @v where empcode = @e', { v: c.manager, e: empcode }, { tx });
    await hist('reporting_manager', h?.reporting_manager, c.manager);
  }
  if (c.status && c.status !== s(h?.employment_status)) {
    await query(
      `update hr_employee set employment_status = @v,
              confirmed_on = case when @v = 'Confirmed' then isnull(@d, cast(getdate() as date)) else confirmed_on end,
              exit_date = case when @v = 'Exited' then isnull(@d, cast(getdate() as date)) else exit_date end where empcode = @e`,
      { v: c.status, d: c.effectiveDate || null, e: empcode }, { tx });
    if (c.status === 'Exited') await query('update employee_master set IsActive = 0 where empcode = @e', { e: empcode }, { tx });
    await hist('employment_status', h?.employment_status, c.status);
  }
  await query('update hr_employee set updated_by = @u, updated_at = getdate() where empcode = @e', { u: by, e: empcode }, { tx });
  await emitEvent('employee.changed', { entityType: 'employee', entityId: empcode, user: { userId: by },
    payload: { empcode, change: await describeChange(c, { tx }), date: c.effectiveDate || d10(new Date()), kind: c.kind, link: `/hrm/employees/${empcode}` } }, { tx });
}

onApproval('employee_change', {
  approved: async (entityId, { tx, by, data }) => applyChange(s(data.change.empcode), data.change, by, { tx }),
  link: (entityId) => `/hrm/employees/${String(entityId).split(':')[0]}`,
});

/** a transfer / promotion / manager / status change: applied now with the approve right, else sent for approval */
export async function changeEmployee(user, empcode, c) {
  const scope = await assertSees(user, 'employees', empcode);
  if (!can(scope.acc, 'employees', 'edit') && !can(scope.acc, 'employees', 'approve')) throw forbidden('You cannot change employees');
  if (!KINDS[c.kind]) throw badRequest('Unknown change');
  await ensureProfile(empcode);
  const change = { ...c, empcode: s(empcode) };
  if (c.manager === s(empcode)) throw badRequest('An employee cannot report to himself');
  if (c.manager) {
    const [m] = await query('select empcode from employee_master where empcode = @m and isnull(IsActive, 1) = 1', { m: c.manager });
    if (!m) throw badRequest('The reporting manager is not an active employee');
  }
  return withTransaction(async (tx) => {
    await audit(user, 'request', `employee_${c.kind}`, empcode, change, { tx });
    if (can(scope.acc, 'employees', 'approve')) {
      await applyChange(s(empcode), change, s(user.userId), { tx });
      return { applied: true, message: 'Change saved' };
    }
    const r = await requestApproval({ type: 'employee_change', entityId: `${s(empcode)}:${Date.now()}`, title: `${await describeChange(change, { tx })} — ${s(empcode)}`,
      requestedBy: s(user.userId), subject: s(empcode), chain: ['role:HR_MANAGER'], data: { change } }, { tx });
    return { applied: !!r.autoApproved, approvalId: r.id, message: r.autoApproved ? 'Change saved' : 'Sent to HR Manager for approval' };
  });
}

export async function employeeHistory(user, empcode) {
  await assertSees(user, 'employees', empcode);
  const rows = await query(
    `select h.*, u.empname as by_name from hr_employee_history h left join employee_master u on u.empcode = h.changed_by
      where h.empcode = @e order by h.changed_at desc, h.id desc`, { e: s(empcode) });
  return rows.map((r) => ({ id: Number(r.id), kind: s(r.kind), field: s(r.field), oldValue: s(r.old_value), newValue: s(r.new_value),
    effectiveDate: d10(r.effective_date), reason: s(r.reason), changedBy: s(r.by_name) || s(r.changed_by), changedAt: r.changed_at }));
}

// ------------------------------------------------------------------ documents
const SIGNS = [
  ['application/pdf', (b) => b.subarray(0, 5).toString('latin1') === '%PDF-'],
  ['image/png', (b) => b.length > 8 && b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG'],
  ['image/jpeg', (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/webp', (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];
/** the content type of an uploaded file by its first bytes (null: not an allowed type) */
export const fileKind = (buf) => SIGNS.find(([, test]) => test(buf))?.[0] ?? null;
/** ID / bank papers need the sensitive right to be seen by others than the employee */
const SENSITIVE_DOCS = new Set(['PAN', 'AADHAAR', 'BANK', 'PASSPORT']);

async function canSeeDoc(acc, doc) {
  if (acc.isAdmin || acc.empcode === s(doc.owner_id)) return true;
  if (!can(acc, 'documents', 'view')) return false;
  return !SENSITIVE_DOCS.has(s(doc.doc_type)) || can(acc, 'employee_sensitive', 'view');
}

export async function documents(user, { owner = '', status = '', expiring = '' } = {}) {
  const acc = await hrAccess(user);
  const scope = can(acc, 'documents', 'view') ? await scopeOf(user, 'documents') : { all: false, codes: acc.empcode ? [acc.empcode] : [] };
  const params = { o: s(owner), st: s(status), ex: expiring ? Number(expiring) : null };
  const rows = await query(
    `select d.id, d.owner_type, d.owner_id, d.doc_type, isnull(t.name, d.doc_type) as type_name, d.title, d.file_name, d.content_type, d.size_bytes,
            d.expiry_date, d.status, d.verified_by, d.verified_at, d.remarks, d.uploaded_by, d.uploaded_at, e.empname
       from hr_document d left join hr_doc_type t on t.code = d.doc_type left join employee_master e on e.empcode = d.owner_id
      where d.is_deleted = 0 and d.owner_type = 'employee' and ${scopeSql(scope, 'd.owner_id', params)}
        and (@o = '' or d.owner_id = @o) and (@st = '' or d.status = @st)
        and (@ex is null or (d.expiry_date is not null and d.expiry_date <= dateadd(day, cast(@ex as int), cast(getdate() as date))))
      order by d.uploaded_at desc`, params);
  const out = [];
  for (const r of rows) {
    out.push({ id: Number(r.id), owner: s(r.owner_id), ownerName: s(r.empname), docType: s(r.doc_type), typeName: s(r.type_name), title: s(r.title),
      fileName: s(r.file_name), contentType: s(r.content_type), size: r.size_bytes, expiryDate: d10(r.expiry_date), status: s(r.status),
      verifiedBy: s(r.verified_by), verifiedAt: r.verified_at, remarks: s(r.remarks), uploadedBy: s(r.uploaded_by), uploadedAt: r.uploaded_at,
      canOpen: await canSeeDoc(acc, r) });
  }
  return out;
}

/** missing mandatory documents of an employee */
export async function missingDocuments(user, empcode) {
  await assertSees(user, 'employees', empcode);
  const rows = await query(
    `select t.code, t.name from hr_doc_type t where t.active = 1 and t.mandatory = 1 and t.applies_to = 'employee'
        and not exists (select 1 from hr_document d where d.owner_type = 'employee' and d.owner_id = @e and d.doc_type = t.code and d.is_deleted = 0)`,
    { e: s(empcode) });
  return rows.map((r) => ({ code: s(r.code), name: s(r.name) }));
}

export async function uploadDocument(user, empcode, { docType, title = '', fileName, data, expiryDate = null }) {
  const acc = await hrAccess(user);
  const self = acc.empcode === s(empcode);
  if (!self) await assertSees(user, 'documents', empcode);
  if (!self && !can(acc, 'documents', 'create')) throw forbidden('You cannot upload documents for others');
  const [type] = await query('select * from hr_doc_type where code = @c and active = 1', { c: s(docType) });
  if (!type) throw badRequest('Choose the document type');
  if (type.has_expiry && !expiryDate) throw badRequest(`${s(type.name)} needs its expiry date`);
  const buf = Buffer.from(String(data ?? '').replace(/^data:[^,]*,/, ''), 'base64');
  const maxKb = Number(await setting('documents.max_kb', '2048')) || 2048;
  if (!buf.length) throw badRequest('The file is empty');
  if (buf.length > maxKb * 1024) throw badRequest(`The file must be at most ${maxKb} KB`);
  const kind = SIGNS.find(([, test]) => test(buf));
  if (!kind) throw badRequest('Upload a PDF, JPG, PNG or WebP file');
  const [row] = await query(
    `insert into hr_document(owner_type, owner_id, doc_type, title, file_name, content_type, size_bytes, data, expiry_date, uploaded_by)
     output inserted.id values ('employee', @o, @t, @ti, @f, @ct, @sz, @d, @ex, @u)`,
    { o: s(empcode), t: s(docType), ti: s(title) || null, f: s(fileName).slice(0, 200) || 'document', ct: kind[0], sz: buf.length,
      d: { type: sql().VarBinary(sql().MAX), value: buf }, ex: expiryDate || null, u: s(user.userId) });
  await audit(user, 'upload', 'document', row.id, { owner: empcode, docType, fileName });
  await emitEvent('document.uploaded', { entityType: 'document', entityId: row.id, user, payload: { empcode: s(empcode), docType: s(docType), document: s(type.name) } });
  return { id: Number(row.id), message: 'Document uploaded' };
}

export async function documentFile(user, id) {
  const [d] = await query('select * from hr_document where id = @id and is_deleted = 0', { id: Number(id) });
  if (!d) throw notFound('Document not found');
  const acc = await hrAccess(user);
  if (acc.empcode !== s(d.owner_id)) await assertSees(user, 'documents', d.owner_id);
  if (!(await canSeeDoc(acc, d))) throw forbidden('You cannot open this document');
  await audit(user, 'download', 'document', d.id, { owner: s(d.owner_id), docType: s(d.doc_type) });
  return { data: d.data, contentType: s(d.content_type), fileName: s(d.file_name) };
}

export async function verifyDocument(user, id, { status, remarks = '' }) {
  if (!['Verified', 'Rejected'].includes(status)) throw badRequest('Status must be Verified or Rejected');
  const acc = await assertCan(user, 'documents', 'edit');
  const [d] = await query('select owner_id from hr_document where id = @id and is_deleted = 0', { id: Number(id) });
  if (!d) throw notFound('Document not found');
  if (s(d.owner_id) === acc.empcode) throw forbidden('You cannot verify your own document');
  await assertSees(user, 'documents', d.owner_id);
  await query('update hr_document set status = @st, remarks = @rm, verified_by = @u, verified_at = getdate() where id = @id',
    { st: status, rm: s(remarks) || null, u: s(user.userId), id: Number(id) });
  await audit(user, status === 'Verified' ? 'verify' : 'reject', 'document', id, { remarks });
  return { message: `Document ${status.toLowerCase()}` };
}

export async function deleteDocument(user, id) {
  await assertCan(user, 'documents', 'delete');
  const [d] = await query('select owner_id from hr_document where id = @id and is_deleted = 0', { id: Number(id) });
  if (!d) throw notFound('Document not found');
  await assertSees(user, 'documents', d.owner_id);
  await query('update hr_document set is_deleted = 1, deleted_by = @u, deleted_at = getdate() where id = @id', { u: s(user.userId), id: Number(id) });
  await audit(user, 'delete', 'document', id, { owner: s(d.owner_id) });
  return { message: 'Document removed' };
}

export async function docTypes() {
  return (await query('select * from hr_doc_type order by applies_to, name')).map((t) => ({
    code: s(t.code), name: s(t.name), appliesTo: s(t.applies_to), mandatory: !!t.mandatory, hasExpiry: !!t.has_expiry, active: !!t.active }));
}
