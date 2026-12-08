'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePortal } from './PortalProvider';
import { isRealAccount, useSupabaseAuth } from '@/lib/supabase/config';
import { loadDbFeeSchedules, loadMyApplications, loadMyNotifications } from '@/lib/supabase/applications';
import { supabaseBrowser } from '@/lib/supabase/browser';

// In real sign-in mode, loads requests from the database into the screens once per page load: an Applicant's own
// requests, or every submitted request for Staff and Admin (and the fee schedules from the database). If the sign-in has expired, it signs the person out of the
// screens and sends them to the login page. Does nothing for the prototype's sample accounts or in prototype mode.
export function SupabaseSync() {
  const { user, act, ready } = usePortal();
  const router = useRouter();
  const [error, setError] = useState('');
  const [notificationError, setNotificationError] = useState('');
  useEffect(() => {
    if (!useSupabaseAuth || !ready || !user || !isRealAccount(user.id)) return;
    let cancelled = false, loading = false;
    const refresh = async () => {
      if (loading) return;
      loading = true;
      try {
        const notifications = await loadMyNotifications();
        if (!cancelled) { act({ type: 'loadNotifications', notifications }); setNotificationError(''); }
      } catch (e) { if (!cancelled) setNotificationError((e as Error).message); }
      finally { loading = false; }
    };
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 30000);
    window.addEventListener('focus', refresh);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
    // Refresh on sign-in and in the background without restarting on each local workflow action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user?.id]);
  // One browser holds one sign-in, shared by all its tabs. If another tab signs in as someone else (or signs out), this
  // tab would keep showing the old account while the server acts as the new one: "This request belongs to another
  // resident", or the page guard sending a resident to the Admin pages. So when the browser's sign-in no longer matches
  // the account on screen, this tab goes to Login. It does not sign out the browser: the other tab stays signed in.
  useEffect(() => {
    if (!useSupabaseAuth || !ready || !user || !isRealAccount(user.id)) return;
    const auth = supabaseBrowser().auth;
    let done = false;
    const compare = (sessionUserId: string | undefined) => {
      if (done || sessionUserId === user.id) return;
      // Signed out (here by Logout, or in another tab): plain Login. Signed in as someone else: Login with the reason.
      done = true; act({ type: 'logout' }); router.replace(sessionUserId ? '/login?switched=1' : '/login');
    };
    const { data: { subscription } } = auth.onAuthStateChange((_event, session) => compare(session?.user.id));
    const recheck = () => { if (document.visibilityState === 'visible') void auth.getSession().then(({ data }) => compare(data.session?.user.id)).catch(() => undefined); };
    window.addEventListener('focus', recheck); document.addEventListener('visibilitychange', recheck);
    return () => { done = true; subscription.unsubscribe(); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user?.id]);
  useEffect(() => {
    if (!useSupabaseAuth || !ready || !user || !isRealAccount(user.id)) return;
    let cancelled = false;
    const requestedAt = Date.now();   // clicks saved after this moment are newer than what this reload brings
    loadMyApplications()
      .then(async applications => {
        if (cancelled) return;
        act({ type: 'loadApplications', applications, requestedAt, ...(user.role === 'resident' ? { replaceOwn: true } : { replaceAll: true }) });
        if (user.role !== 'resident') { const schedules = await loadDbFeeSchedules(); if (!cancelled) act({ type: 'loadSchedules', schedules }); }
      })
      .catch(e => {
        if (cancelled) return;
        if ((e as Error & { status?: number }).status === 401) { act({ type: 'logout' }); router.push('/login'); return; }
        setError((e as Error).message);
      });
    return () => { cancelled = true; };
    // act and router change identity between renders; loading once per user and page load is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user?.id]);
  return error || notificationError ? <p role="alert" className="m-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2">{error || notificationError}</p> : null;
}
