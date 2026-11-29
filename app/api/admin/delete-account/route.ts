// Admin > User Management > Delete Account: preview what would be deleted, then delete a resident account with its
// requests and files. Refused for accounts with an issued clearance or a recorded receipt (lib/fileRemoval.ts).
import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/server/currentUser';
import { supabaseAdmin } from '@/lib/supabase/server';
import { accountRemovalPlan, removeResidentAccount } from '@/lib/server/fileRemoval';
import { CONFIRM_WORD } from '@/lib/fileRemoval';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const me = await currentUser();
  if ('error' in me) return me.error;
  if (me.user.role !== 'admin') return reply({ error: 'Only Admin can delete accounts.' }, 403);
  const body = await request.json().catch(() => null) as { action?: unknown; residentId?: unknown; reason?: unknown; confirm?: unknown } | null;
  const id = typeof body?.residentId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.residentId) ? body.residentId : '';
  if (!id) return reply({ error: 'Choose the account.' }, 400);
  const db = supabaseAdmin();
  try {
    if (body?.action === 'preview') {
      const plan = await accountRemovalPlan(db, id);
      if (!plan) return reply({ error: 'This account does not exist.' }, 404);
      return reply({ requests: plan.requests.map(r => ({ reference: r.reference, status: r.status })), validIds: plan.validIds, otherFiles: plan.otherFiles, blocker: plan.blocker });
    }
    if (body?.action !== 'delete') return reply({ error: 'Choose preview or delete.' }, 400);
    const reason = String(body.reason ?? '').trim().slice(0, 300);
    if (!reason) return reply({ error: 'Give the reason for deleting this account.' }, 400);
    if (body.confirm !== CONFIRM_WORD) return reply({ error: `Type ${CONFIRM_WORD} to confirm.` }, 400);
    const done = await removeResidentAccount(db, id, { id: me.user.id, role: me.user.role }, reason);
    return done.ok ? reply({ files: done.files, requests: done.requests }) : reply({ error: done.error }, done.status);
  } catch (e) {
    return reply({ error: (e as Error).message }, 503);
  }
}
