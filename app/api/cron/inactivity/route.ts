// Unpaid requests, automatic: Vercel Cron calls this once a day at 9:00 AM Manila (vercel.json), so reminder texts
// arrive in the morning, with "Authorization: Bearer <CRON_SECRET>". Rules: lib/inactivity.ts; the run:
// lib/server/inactivity.ts. Without CRON_SECRET (local runs, before deployment) it does nothing.
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/server';
import { runInactivityCheck } from '@/lib/server/inactivity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'The automatic reminders are not set up (CRON_SECRET).' }, { status: 503 });
  if (request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  try {
    const ranAt = new Date().toISOString();
    return NextResponse.json({ ranAt, ...(await runInactivityCheck(supabaseAdmin(), ranAt)) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
}
