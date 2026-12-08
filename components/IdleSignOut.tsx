'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePortal } from './PortalProvider';
import { Modal } from './Modal';
import { IDLE_MINUTES, idlePhase } from '@/lib/idle';
import { useSupabaseAuth } from '@/lib/supabase/config';
import { supabaseBrowser } from '@/lib/supabase/browser';

// Signs out a tab nobody has used for a while (limits: lib/idle.ts), with a one-minute "Still there?" warning first.
// Activity in any tab of this browser counts, because the tabs share one sign-in: the time of the last click, key, scroll
// or mouse move is kept in localStorage, so a tab left open in the background is not signed out while another is in use.
// Timestamps (not a countdown) decide, so a sleeping computer or a throttled background tab is handled on its next check.
const KEY = 'sj-last-activity';
export const IDLE_NOTICE_KEY = 'sj-idle-signed-out';   // read once by the Login page to say why
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'mousemove'] as const;

export function IdleSignOut() {
  const { user, act } = usePortal();
  const router = useRouter();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const warning = useRef(false), memory = useRef(Date.now()), signOutNow = useRef<() => void>();
  const read = () => { try { const v = Number(localStorage.getItem(KEY)); return v > 0 ? v : memory.current; } catch { return memory.current; } };
  const write = (at: number) => { memory.current = at; try { localStorage.setItem(KEY, String(at)); } catch { /* the in-memory time still works for this tab */ } };

  // Record activity everywhere, signed in or not (typing on the Login page starts a fresh clock). While the warning shows,
  // only its button counts, so moving the mouse toward it does not close it.
  useEffect(() => {
    let lastWrite = 0;
    const mark = () => { if (warning.current) return; const now = Date.now(); if (now - lastWrite < 5000) return; lastWrite = now; write(now); };
    EVENTS.forEach(e => window.addEventListener(e, mark, { passive: true, capture: true }));
    return () => EVENTS.forEach(e => window.removeEventListener(e, mark, { capture: true }));
  }, []);

  useEffect(() => {
    if (!user) { warning.current = false; setSecondsLeft(null); return; }
    const role = user.role; let done = false;
    const signOut = async () => {
      done = true; warning.current = false; setSecondsLeft(null);
      try { sessionStorage.setItem(IDLE_NOTICE_KEY, String(IDLE_MINUTES[role])); } catch { /* the Login page then shows no reason */ }
      if (useSupabaseAuth) await supabaseBrowser().auth.signOut({ scope: 'local' }).catch(() => undefined);
      act({ type: 'logout' }); router.replace('/login');
    };
    const check = () => {
      if (done) return;
      const p = idlePhase(read(), Date.now(), role);
      if (p.phase === 'out') { void signOut(); return; }
      warning.current = p.phase === 'warning';
      setSecondsLeft(p.phase === 'warning' ? p.secondsLeft : null);
    };
    signOutNow.current = () => void signOut();
    check();
    const timer = window.setInterval(check, 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible); window.addEventListener('focus', check);
    return () => { done = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', check); };
  }, [user?.id, user?.role]);

  if (secondsLeft === null || !user) return null;
  const stay = () => { write(Date.now()); warning.current = false; setSecondsLeft(null); };
  return <Modal title="Still there?" onClose={stay} compact>
    <p className="text-sm mt-4" aria-live="polite">You will be signed out in <strong>{secondsLeft} seconds</strong> because there has been no activity for a while. Anything not yet saved will be lost.</p>
    <div className="flex flex-col gap-2 mt-5">
      <button type="button" className="primary-btn" autoFocus onClick={stay}>Stay signed in</button>
      <button type="button" className="secondary-btn" onClick={() => signOutNow.current?.()}>Sign out now</button>
    </div>
  </Modal>;
}
