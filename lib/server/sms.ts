// Text messages from the website itself (payment reminders, lib/server/inactivity.ts). Same Semaphore account and approved
// sender name as the sign-in codes (Capstone-supabase/supabase/functions/send-sms-hook), but this runs on Vercel, so the
// key is a Vercel setting: SEMAPHORE_API_KEY (and optionally SEMAPHORE_SENDER_NAME). Without the key nothing is sent and
// the reminders still go out in the portal. Never logs the number or the key.
const SENDER = () => process.env.SEMAPHORE_SENDER_NAME || 'BrgySJMR';

// 09XXXXXXXXX, +639XXXXXXXXX or 639XXXXXXXXX -> 09XXXXXXXXX (Semaphore's format). Anything else is refused.
export function toLocalMobile(raw: string): string | null {
  const d = (raw || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
  if (/^09\d{9}$/.test(d)) return d;
  if (/^639\d{9}$/.test(d)) return '0' + d.slice(2);
  return null;
}

export const smsConfigured = () => !!process.env.SEMAPHORE_API_KEY;

export async function sendSms(rawNumber: string, message: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const apikey = process.env.SEMAPHORE_API_KEY;
  if (!apikey) return { ok: false, error: 'SMS is not set up (SEMAPHORE_API_KEY).' };
  const number = toLocalMobile(rawNumber);
  if (!number) return { ok: false, error: 'No valid Philippine mobile number on the request.' };
  try {
    const res = await fetch('https://semaphore.co/api/v4/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ apikey, number, message, sendername: SENDER() }),
    });
    const body = await res.json().catch(() => null);
    // Semaphore answers a list of queued messages; a refusal is an object (or a list whose entries carry an error).
    const refused = !res.ok || !Array.isArray(body) || body.some((m: { status?: string }) => /fail|refund/i.test(String(m?.status ?? '')));
    return refused ? { ok: false, error: `Semaphore refused the text (HTTP ${res.status}).` } : { ok: true };
  } catch {
    return { ok: false, error: 'Semaphore could not be reached.' };
  }
}
