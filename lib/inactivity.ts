// Unpaid requests (agreed 2026-12-08; extra, not in the paper). A request at Awaiting OR waits on the Applicant to pay at
// the Municipal Treasury and upload the Official Receipt. Counted from its LAST RECORDED ACTIVITY (lib/waiting.ts):
//   day 3  : reminder 1 (in the portal and by text)
//   day 7  : reminder 2
//   day 30 : the request is voided by the system, at least VOID_NOTICE_DAYS after reminder 2 (so a request that was
//            already old when this started, or a missed run, still gets a warning first).
// Staff sending a receipt back for correction is new activity: the count starts again. A request with an open correction
// request waits on Staff, so it is left alone. The daily run is app/api/cron/inactivity. Change the numbers here only.
import type { Application } from '@/types';
import { lastActivity } from './waiting';

export const REMINDER_1_DAYS = 3;
export const REMINDER_2_DAYS = 7;
export const VOID_DAYS = 30;
export const VOID_NOTICE_DAYS = 7;
// Only requests that started waiting for payment on or after this moment: requests already waiting when the reminders were
// switched on (including the UAT participants') get no surprise texts and are not voided by the system. Admin can void old
// ones with the bulk void in Transaction Reversion.
export const REMINDERS_START = '2026-12-09T00:00:00+08:00';

// The audit actions that record each step (also how the daily run knows what was already sent).
export const REMINDER_ACTIONS = { 1: 'Payment reminder 1 sent', 2: 'Payment reminder 2 sent' } as const;
export const AUTO_VOID_ACTION = 'Voided automatically: unpaid for 30 days';

export interface SentReminder { reference: string; step: 1 | 2; since: string; sentAt: string }
export type InactivityPlan = { step: 1 | 2 | 'void'; since: string; voidOn: string };

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(iso) || 0;

// What the daily run should do with this request today, or null for nothing.
export function inactivityStep(a: Application, sent: SentReminder[], now: number = Date.now(), start: string = REMINDERS_START): InactivityPlan | null {
  if (a.status !== 'Awaiting OR' || a.corrections?.some(c => c.status === 'Open')) return null;
  const since = lastActivity(a), idle = now - at(since);
  if (at(since) < at(start)) return null;
  const mine = (step: 1 | 2) => sent.find(r => r.reference === a.reference && r.step === step && r.since === since);
  const second = mine(2);
  const voidOn = new Date(Math.max(at(since) + VOID_DAYS * DAY, (second ? at(second.sentAt) : now) + VOID_NOTICE_DAYS * DAY)).toISOString();
  if (second && idle >= VOID_DAYS * DAY && now >= at(voidOn)) return { step: 'void', since, voidOn };
  if (!second && idle >= REMINDER_2_DAYS * DAY) return { step: 2, since, voidOn };
  if (!second && !mine(1) && idle >= REMINDER_1_DAYS * DAY) return { step: 1, since, voidOn };
  return null;
}

const peso = (n: number) => '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });

// The portal notice (no length limit).
export function reminderNotice(a: Application, plan: InactivityPlan): string {
  const fee = a.assessment ? ` (${peso(a.assessment.total)})` : '';
  const first = plan.step === 1 ? 'Reminder' : 'Second reminder';
  return `${first}: your ${a.clearanceType} request ${a.reference} is waiting for payment${fee}. Pay at the Municipal Treasury, then upload your Official Receipt here or bring it to the barangay office. If nothing is received, the request will be voided on ${day(plan.voidOn)}.`;
}

// The text message: one SMS (160 characters) so each reminder costs one credit. Plain "P" because the peso sign
// would switch the whole text to a 70-character encoding.
export function reminderText(a: Application, plan: InactivityPlan): string {
  const fee = a.assessment ? ` (P${a.assessment.total.toFixed(2)})` : '';
  const text = `Brgy San Jose: ${a.reference} is waiting for payment${fee}. Upload your OR in the portal or bring it to the barangay by ${shortDay(plan.voidOn)} or it will be voided.`;
  return text.length <= 160 ? text : `Brgy San Jose: ${a.reference} is waiting for payment. Upload your OR or bring it to the barangay by ${shortDay(plan.voidOn)} or it will be voided.`;
}

export const voidNotice = (a: Application) =>
  `Your ${a.clearanceType} request ${a.reference} was voided because no payment was received for ${VOID_DAYS} days. You can submit a new request anytime. If you already paid, bring your Official Receipt to the barangay office.`;
