// Notification engine: in-app notifications (bell, unread count, history) and e-mail, from templates with {{placeholders}}.
// Recipients: employee codes, 'admin', 'role:HR_MANAGER' (everybody holding the role), 'manager:<empcode>'.
// An event key makes a notification idempotent: the same key never reaches a recipient twice (unique index).
// E-mails are queued here and sent by the EMAIL job (email.js) when e-mail is switched on in HR Settings.
import { query } from '../../../db/index.js';
import { s } from '../../../utils/values.js';
import { employeeInfo, setting } from './common.js';
import { holdersOf } from './access.js';

export const fill = (text, data) => String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (data[k] === undefined || data[k] === null ? '' : String(data[k])));

/** recipient specs → distinct user ids */
export async function resolveRecipients(specs, { tx } = {}) {
  const out = new Set();
  for (const spec of specs.flat().filter(Boolean).map(s)) {
    if (spec.startsWith('role:')) (await holdersOf(spec.slice(5))).forEach((c) => out.add(c));
    else if (spec.startsWith('manager:')) {
      const info = (await employeeInfo([spec.slice(8)], { tx })).get(spec.slice(8));
      if (info?.manager) out.add(info.manager);
    } else out.add(spec.startsWith('emp:') ? spec.slice(4) : spec);
  }
  return [...out];
}

/**
 * Send a template to recipients. data fills the placeholders; link opens the related page; eventKey makes it idempotent.
 * Returns how many notifications were created.
 */
export async function notify({ to, template, data = {}, link = '', eventKey = null }, { tx } = {}) {
  const [tpl] = await query('select * from hr_notification_template where code = @c', { c: template }, { tx });
  if (!tpl || !tpl.enabled) return 0;
  const recipients = await resolveRecipients(Array.isArray(to) ? to : [to], { tx });
  if (!recipients.length) return 0;
  const emailOn = tpl.send_email && (await setting('email.enabled', '0')) === '1';
  const title = fill(tpl.subject, data).slice(0, 200);
  const body = fill(tpl.body, data).slice(0, 1000);
  let created = 0;
  for (const r of recipients) {
    const [pref] = await query('select in_app, email from hr_notification_pref where recipient = @r and category = @c',
      { r, c: s(tpl.category) }, { tx });
    const inApp = tpl.send_in_app && (pref ? !!pref.in_app : true);
    const mail = emailOn && (pref ? !!pref.email : true) && r !== 'admin';
    if (!inApp && !mail) continue;
    const rows = await query(
      `insert into hr_notification(recipient, title, body, link, category, event_key, is_read, email_status)
       output inserted.id
       select @r, @t, @b, @l, @c, @k, case when @inApp = 1 then 0 else 1 end, case when @mail = 1 then 'queued' end
        where @k is null or not exists (select 1 from hr_notification where recipient = @r and event_key = @k)`,
      { r, t: title, b: body, l: link || null, c: s(tpl.category), k: eventKey, inApp: inApp ? 1 : 0, mail: mail ? 1 : 0 }, { tx });
    created += rows.length;
  }
  return created;
}

// ------------------------------------------------------------------ the user's notifications
export async function myNotifications(userId, { unreadOnly = false, limit = 50, before = null } = {}) {
  const rows = await query(
    `select top (@n) id, title, body, link, category, is_read, created_at from hr_notification
      where recipient = @r and (@unread = 0 or is_read = 0) and (@before is null or id < @before)
        and not (is_read = 1 and email_status is not null and read_at is null)   -- e-mail only, never shown in-app
      order by id desc`,
    { r: userId, unread: unreadOnly ? 1 : 0, n: Math.min(200, Number(limit) || 50), before: before ? Number(before) : null });
  return rows.map((r) => ({ id: Number(r.id), title: s(r.title), body: s(r.body), link: s(r.link), category: s(r.category), read: !!r.is_read, at: r.created_at }));
}

export async function unreadCount(userId) {
  const [r] = await query('select count(*) as k from hr_notification where recipient = @r and is_read = 0', { r: userId });
  return Number(r.k);
}

export async function markRead(userId, ids = null) {
  if (ids && ids.length) {
    const params = { r: userId };
    const list = ids.slice(0, 500).map((id, i) => { params[`i${i}`] = Number(id); return `@i${i}`; }).join(', ');
    await query(`update hr_notification set is_read = 1, read_at = getdate() where recipient = @r and is_read = 0 and id in (${list})`, params);
  } else {
    await query('update hr_notification set is_read = 1, read_at = getdate() where recipient = @r and is_read = 0', { r: userId });
  }
  return { unread: await unreadCount(userId) };
}

export async function preferences(userId) {
  const cats = await query('select distinct category from hr_notification_template order by category');
  const prefs = new Map((await query('select category, in_app, email from hr_notification_pref where recipient = @r', { r: userId }))
    .map((p) => [s(p.category), p]));
  return cats.map((c) => { const p = prefs.get(s(c.category)); return { category: s(c.category), inApp: p ? !!p.in_app : true, email: p ? !!p.email : true }; });
}

export async function savePreferences(userId, list) {
  for (const p of list) {
    await query(
      `merge hr_notification_pref t using (select @r as recipient, @c as category) x on t.recipient = x.recipient and t.category = x.category
       when matched then update set in_app = @a, email = @m
       when not matched then insert (recipient, category, in_app, email) values (@r, @c, @a, @m);`,
      { r: userId, c: p.category, a: p.inApp ? 1 : 0, m: p.email ? 1 : 0 });
  }
  return preferences(userId);
}
