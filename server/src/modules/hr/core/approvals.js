// Approvals: any HR request (leave, regularization, requisition, offer, payroll, separation, employee change …) goes
// through a chain of approval steps. A chain is a list of approvers: 'manager' (the subject employee's reporting manager),
// 'role:HR_MANAGER' (anybody holding the role), 'emp:E0001'. Steps whose approver would be the requester himself, or
// that have nobody (no manager), are skipped; a chain left empty is approved at once. Each module registers what
// happens when its request is finally approved or rejected (onApproval). Reminders and escalation: workflow
// APPROVAL_FOLLOW_UP (workflow.js).
import { query, withTransaction } from '../../../db/index.js';
import { badRequest, conflict, forbidden, notFound } from '../../../middleware/errors.js';
import { s } from '../../../utils/values.js';
import { audit, displayName, employeeInfo } from './common.js';
import { hrAccess } from './access.js';
import { notify } from './notify.js';

const handlers = new Map();
/** register what a request type does when approved / rejected: { approved(entityId, ctx), rejected(entityId, ctx), link(entityId) } */
export function onApproval(type, handler) { handlers.set(type, handler); }

/** one step: { approver } or { approverRole }, or null when the step has nobody */
async function resolveStep(spec, subject, requester, { tx }) {
  const v = s(spec);
  if (v === 'manager') {
    const info = (await employeeInfo([subject], { tx })).get(s(subject));
    const m = info?.manager;
    return m && m !== requester ? { approver: m } : null;
  }
  if (v.startsWith('role:')) return { approverRole: v.slice(5) };
  if (v.startsWith('emp:')) return v.slice(4) !== requester ? { approver: v.slice(4) } : null;
  return null;
}

async function notifyStep(row, { tx }) {
  const to = row.approver ? [row.approver] : [`role:${row.approver_role}`];
  const info = (await employeeInfo([row.requested_by], { tx })).get(s(row.requested_by));
  await notify({ to, template: 'APPROVAL_PENDING', data: { title: row.title, requester: displayName(info, row.requested_by) },
    link: '/hrm/approvals', eventKey: `approval:${row.id}:pending` }, { tx });
}

/**
 * Start an approval. chain: ['manager', 'role:HR_MANAGER', …]. requestedBy: user id; subject: the employee it is about.
 * Returns { id } of the first step, or { autoApproved: true } when no step needs anybody (the handler has run).
 */
export async function requestApproval({ type, entityId, title, requestedBy, subject, chain, data = {}, dueHours = 48 }, { tx } = {}) {
  const steps = [];
  for (const spec of chain) {
    const st = await resolveStep(spec, subject ?? requestedBy, s(requestedBy), { tx });
    if (st) steps.push(st);
  }
  if (!steps.length) {
    await handlers.get(type)?.approved?.(s(entityId), { tx, by: s(requestedBy), remarks: 'No approver needed', data });
    return { autoApproved: true };
  }
  const [row] = await query(
    `insert into hr_approval(approval_type, entity_id, title, requested_by, step, total_steps, approver, approver_role, due_at, data)
     output inserted.*
     values (@t, @e, @title, @rb, 1, @n, @a, @ar, dateadd(hour, @due, getdate()), @d)`,
    { t: type, e: s(entityId), title, rb: s(requestedBy), n: steps.length, a: steps[0].approver ?? null, ar: steps[0].approverRole ?? null,
      due: dueHours, d: JSON.stringify({ ...data, chain: steps, subject: s(subject ?? requestedBy) }) }, { tx });
  await notifyStep(row, { tx });
  return { id: Number(row.id) };
}

/** may this user decide the step? (named approver, holder of the step's role, the escalation target, or admin) */
async function canDecide(row, user) {
  const acc = await hrAccess(user);
  if (acc.isAdmin) return true;
  const me = acc.userId;
  return s(row.approver) === me || s(row.escalated_to) === me || (row.approver_role && acc.roles.includes(s(row.approver_role)));
}

const shape = (r) => {
  let data = {};
  try { data = JSON.parse(r.data || '{}'); } catch { /* keep {} */ }
  return {
    id: Number(r.id), type: s(r.approval_type), entityId: s(r.entity_id), title: s(r.title), requestedBy: s(r.requested_by),
    requestedByName: s(r.requested_by_name), requestedAt: r.requested_at, step: r.step, totalSteps: r.total_steps,
    approver: s(r.approver), approverName: s(r.approver_name), approverRole: s(r.approver_role), status: s(r.status), dueAt: r.due_at,
    overdue: !!r.is_overdue, reminders: r.reminders, escalatedTo: s(r.escalated_to),
    decidedBy: s(r.decided_by), decidedAt: r.decided_at, remarks: s(r.remarks), data, link: handlers.get(s(r.approval_type))?.link?.(s(r.entity_id)) ?? '',
  };
};
const SELECT = `select a.*, rq.empname as requested_by_name, ap.empname as approver_name,
    case when a.status = 'Pending' and a.due_at < getdate() then 1 else 0 end as is_overdue from hr_approval a
  left join employee_master rq on rq.empcode = a.requested_by left join employee_master ap on ap.empcode = a.approver`;

/** the approvals waiting for this user (admin: all) */
export async function inbox(user) {
  const acc = await hrAccess(user);
  const params = { me: acc.userId };
  const roles = acc.roles.map((r, i) => { params[`r${i}`] = r; return `@r${i}`; });
  const rows = await query(
    `${SELECT} where a.status = 'Pending' and (${acc.isAdmin ? '1 = 1' : `a.approver = @me or a.escalated_to = @me${roles.length ? ` or a.approver_role in (${roles.join(', ')})` : ''}`})
      order by a.requested_at`, params);
  return rows.map(shape);
}

/** requests this user made, and decisions he took (latest first) */
export async function history(user, { limit = 100 } = {}) {
  const acc = await hrAccess(user);
  const rows = await query(
    `${SELECT} where ${acc.isAdmin ? "a.status <> 'Pending'" : '(a.requested_by = @me or a.decided_by = @me)'}
      order by isnull(a.decided_at, a.requested_at) desc offset 0 rows fetch next @n rows only`, { me: acc.userId, n: Math.min(500, limit) });
  return rows.map(shape);
}

/** every step of the approvals of one record (timeline): for HR / admin, and for the people in the steps */
export async function trail(user, type, entityId) {
  const rows = (await query(`${SELECT} where a.approval_type = @t and a.entity_id = @e order by a.id`, { t: type, e: s(entityId) })).map(shape);
  const acc = await hrAccess(user);
  const involved = rows.some((r) => [r.requestedBy, r.approver, r.decidedBy, r.escalatedTo].includes(acc.userId) || acc.roles.includes(r.approverRole));
  if (!acc.isAdmin && !acc.rights.get('approvals')?.view && !involved) throw forbidden('You cannot see these approvals');
  return rows;
}

/** approve / reject a step; on the last approval (or any rejection) the module's handler runs in the same transaction */
export async function decide(id, user, approve, remarks = '') {
  return withTransaction(async (tx) => {
    const [row] = await query('select * from hr_approval with (updlock, rowlock) where id = @id', { id: Number(id) }, { tx });
    if (!row) throw notFound('Approval not found');
    if (s(row.status) !== 'Pending') throw conflict(`This request is already ${s(row.status).toLowerCase()}`);
    if (!(await canDecide(row, user))) throw forbidden('This approval is not yours to decide');
    if (s(row.requested_by) === s(user.userId) && user.role !== 'admin') throw forbidden('You cannot approve your own request');
    if (!approve && !s(remarks)) throw badRequest('Give a reason for the rejection');
    await query(`update hr_approval set status = @st, decided_by = @u, decided_at = getdate(), remarks = @rm where id = @id`,
      { st: approve ? 'Approved' : 'Rejected', u: s(user.userId), rm: s(remarks) || null, id: row.id }, { tx });
    await audit(user, approve ? 'approve' : 'reject', `approval:${s(row.approval_type)}`, s(row.entity_id), { step: row.step, remarks }, { tx });
    const data = JSON.parse(row.data || '{}');
    const handler = handlers.get(s(row.approval_type));
    if (approve && row.step < row.total_steps) {
      const next = data.chain[row.step];
      const [nextRow] = await query(
        `insert into hr_approval(approval_type, entity_id, title, requested_by, requested_at, step, total_steps, approver, approver_role, due_at, data)
         output inserted.*
         values (@t, @e, @title, @rb, @ra, @step, @n, @a, @ar, dateadd(hour, 48, getdate()), @d)`,
        { t: row.approval_type, e: row.entity_id, title: row.title, rb: row.requested_by, ra: row.requested_at, step: row.step + 1,
          n: row.total_steps, a: next.approver ?? null, ar: next.approverRole ?? null, d: row.data }, { tx });
      await notifyStep(nextRow, { tx });
      await handler?.stepped?.(s(row.entity_id), { tx, by: s(user.userId), step: row.step, remarks, data });
      return { status: 'Pending', nextStep: row.step + 1 };
    }
    if (approve) await handler?.approved?.(s(row.entity_id), { tx, by: s(user.userId), remarks, data });
    else await handler?.rejected?.(s(row.entity_id), { tx, by: s(user.userId), remarks, data });
    const decider = (await employeeInfo([user.userId], { tx })).get(s(user.userId));
    await notify({ to: [s(row.requested_by)], template: 'APPROVAL_DECIDED',
      data: { title: row.title, decision: approve ? 'approved' : 'rejected', decidedBy: displayName(decider, user.userId), remarks: s(remarks) },
      link: handler?.link?.(s(row.entity_id)) ?? '/hrm/approvals', eventKey: `approval:${row.id}:decided` }, { tx });
    return { status: approve ? 'Approved' : 'Rejected' };
  });
}

/** withdraw the pending step(s) of a record (the requester cancelled it) */
export async function cancelApprovals(type, entityId, user, { tx } = {}) {
  await query(`update hr_approval set status = 'Cancelled', decided_by = @u, decided_at = getdate() where approval_type = @t and entity_id = @e and status = 'Pending'`,
    { t: type, e: s(entityId), u: s(user?.userId) || 'system' }, { tx });
}
