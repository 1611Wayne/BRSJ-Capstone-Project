// Admin > Reports > Leftover Files: preview, then delete the uploaded files that no request or account points to.
import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/server/currentUser';
import { supabaseAdmin } from '@/lib/supabase/server';
import { findLeftovers, removeLeftovers } from '@/lib/server/fileRemoval';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const me = await currentUser();
  if ('error' in me) return me.error;
  if (me.user.role !== 'admin') return reply({ error: 'Only Admin can remove leftover files.' }, 403);
  const body = await request.json().catch(() => null) as { action?: unknown; expected?: unknown } | null;
  const db = supabaseAdmin(), now = new Date().toISOString();
  try {
    if (body?.action === 'preview') {
      const found = await findLeftovers(db, now);
      return reply({ files: found.length, validIds: found.filter(f => f.bucket === 'valid-ids').length });
    }
    if (body?.action !== 'remove') return reply({ error: 'Choose preview or remove.' }, 400);
    if (!Number.isSafeInteger(body.expected)) return reply({ error: 'Preview first.' }, 400);
    const done = await removeLeftovers(db, { id: me.user.id, role: me.user.role }, now, Number(body.expected));
    return done.ok ? reply({ removed: done.removed, failed: done.failed }) : reply({ error: done.error }, done.status);
  } catch (e) {
    return reply({ error: (e as Error).message }, 503);
  }
}
