// The daily run for unpaid requests (rules and wording: lib/inactivity.ts; called by app/api/cron/inactivity).
// Each reminder goes out in the portal and by text, and is recorded in the Audit Trail (role "system"). A reminder counts
// as sent only if at least one of the two reached the person; if neither did, nothing is recorded, so the request is
// never voided without a warning. Voiding changes the status only while the request is still Awaiting OR at that moment.
import type { SupabaseClient } from '@supabase/supabase-js';
import { APPLICATION_SELECT, toApplication } from './applicationRows';
import { sendSms } from './sms';
import { AUTO_VOID_ACTION, REMINDER_ACTIONS, VOID_DAYS, inactivityStep, reminderNotice, reminderText, voidNotice, type InactivityPlan, type SentReminder } from '@/lib/inactivity';
import type { Application } from '@/types';

type Db = SupabaseClient;
const MAX_TEXTS_PER_RUN = 100;   // every text costs Semaphore credit; the rest wait for tomorrow's run

// One portal notice per request and kind: an unread one with the same key is replaced instead of repeated.
async function notice(db: Db, a: Application, event: 'payment_reminder' | 'request_voided', message: string) {
  const row = { user_id: a.residentId, application_id: a.dbId, event, message, dedupe_key: `${event}:${a.reference}` };
  const { error } = await db.from('notifications').insert(row);
  if (!error) return true;
  if (error.code !== '23505') return false;
  const { error: updateError } = await db.from('notifications').update({ message, created_at: new Date().toISOString() })
    .eq('user_id', a.residentId).eq('dedupe_key', row.dedupe_key).is('read_at', null);
  return !updateError;
}

export async function runInactivityCheck(db: Db, now: string) {
  const { data: rows, error } = await db.from('applications').select(APPLICATION_SELECT).eq('status', 'Awaiting OR').order('id', { ascending: false }).limit(500);   // newest first: old requests before REMINDERS_START never qualify
  if (error) throw new Error('Could not read the requests waiting for payment.');
  const apps = (rows ?? []).map(r => toApplication(r));
  if (!apps.length) return { checked: 0, reminders: 0, texts: 0, voided: 0, problems: [] as string[] };

  const { data: logs, error: logError } = await db.from('audit_logs').select('reference_no, action, new_value, created_at')
    .in('action', [REMINDER_ACTIONS[1], REMINDER_ACTIONS[2]]).in('reference_no', apps.map(a => a.reference));
  if (logError) throw new Error('Could not read the reminders already sent.');
  const sent: SentReminder[] = (logs ?? []).map(l => ({ reference: l.reference_no, step: l.action === REMINDER_ACTIONS[1] ? 1 : 2, since: (l.new_value as { since?: string } | null)?.since ?? '', sentAt: l.created_at }));

  let reminders = 0, texts = 0, voided = 0;
  const problems: string[] = [];
  const nowMs = Date.parse(now);
  for (const a of apps) {
    const plan = inactivityStep(a, sent, nowMs);
    if (!plan) continue;
    if (plan.step === 'void') { if (await voidRequest(db, a, plan, problems)) voided++; continue; }
    const inApp = await notice(db, a, 'payment_reminder', reminderNotice(a, plan));
    let text: { ok: boolean; error?: string } = { ok: false, error: 'Daily text limit reached; sent tomorrow.' };
    if (texts < MAX_TEXTS_PER_RUN) { text = await sendSms(a.contact, reminderText(a, plan)); if (text.ok) texts++; }
    if (!inApp && !text.ok) { problems.push(`${a.reference}: reminder ${plan.step} not delivered (${text.error ?? 'portal notice failed'}).`); continue; }
    const { error: auditError } = await db.from('audit_logs').insert({
      user_id: null, role: 'system', action: REMINDER_ACTIONS[plan.step], application_id: a.dbId, reference_no: a.reference, old_value: null,
      new_value: { since: plan.since, voidOn: plan.voidOn, portal: inApp, text: text.ok ? 'sent' : text.error },
      reason: `No payment or receipt since ${plan.since.slice(0, 10)}.`, reversion: false,
    });
    if (auditError) problems.push(`${a.reference}: reminder ${plan.step} sent but not recorded (${auditError.message}).`);
    else reminders++;
  }
  return { checked: apps.length, reminders, texts, voided, problems };
}

async function voidRequest(db: Db, a: Application, plan: InactivityPlan, problems: string[]) {
  const { data: changed, error } = await db.from('applications').update({ status: 'Void' }).eq('id', a.dbId!).eq('status', 'Awaiting OR').select('id');
  if (error) { problems.push(`${a.reference}: could not be voided (${error.message}).`); return false; }
  if (!changed?.length) return false;   // paid or changed a moment ago
  const { error: auditError } = await db.from('audit_logs').insert({
    user_id: null, role: 'system', action: AUTO_VOID_ACTION, application_id: a.dbId, reference_no: a.reference,
    old_value: { status: 'Awaiting OR' }, new_value: { status: 'Void', since: plan.since },
    reason: `No payment or receipt for ${VOID_DAYS} days after the assessment or the last activity, and two reminders were sent.`, reversion: false,
  });
  if (auditError) {
    // Nothing happens without a record: put the request back and try again tomorrow.
    await db.from('applications').update({ status: 'Awaiting OR' }).eq('id', a.dbId!).eq('status', 'Void');
    problems.push(`${a.reference}: not voided, the audit entry failed (${auditError.message}).`);
    return false;
  }
  await db.from('application_status_history').insert({ application_id: a.dbId, old_status: 'Awaiting OR', new_status: 'Void', changed_by: null });
  if (!(await notice(db, a, 'request_voided', voidNotice(a)))) problems.push(`${a.reference}: voided, but the portal notice failed.`);
  return true;
}
