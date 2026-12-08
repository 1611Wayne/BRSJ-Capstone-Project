import type { Application } from '@/types';

// Bulk void (Admin) and bulk reject (Staff). Each request still goes through the same single step as before (the Transaction
// Reversion's Void, or Staff's Reject), so the server checks each one and records one audit entry per request. Nothing is deleted.

// At most this many in one run: each one is saved on the server in turn, and the page must stay open until they finish.
export const BULK_LIMIT = 200;

// Bulk void is for unfinished requests. An issued clearance (Ready for Download, Closed - Cleared) is voided one at a time
// through the Transaction Reversion form, where the Admin sees the full record first.
export const BULK_VOID_STATUSES = ['Pending Assessment', 'Under Review', 'Awaiting OR', 'For Checking', 'Rejected'] as const;
export const bulkVoidable = (a: Application) => (BULK_VOID_STATUSES as readonly string[]).includes(a.status);

// The same stages where a single rejection is allowed (lib/workflow.ts, 'reject').
export const BULK_REJECT_STATUSES = ['Pending Assessment', 'Under Review'] as const;
export const bulkRejectable = (a: Application) => (BULK_REJECT_STATUSES as readonly string[]).includes(a.status);

// The confirmation: the person types how many requests they are changing.
export const confirmsCount = (typed: string, count: number) => typed.trim() === String(count);

// Runs one step per reference and keeps going past a refusal, so one bad request does not stop the rest.
export function runBulk(references: string[], step: (reference: string) => void) {
  const failed: { reference: string; message: string }[] = [];
  let done = 0;
  for (const reference of references) {
    try { step(reference); done++; } catch (e) { failed.push({ reference, message: (e as Error).message }); }
  }
  return { done, failed };
}
