'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Application, PortalState, UploadedDocument, User } from '@/types';
import { mockUsers } from '@/data/mockUsers';
import { mockApplications } from '@/data/mockApplications';
import { mockFeeSchedules } from '@/data/mockFeeSchedules';
import { mockAuditLogs } from '@/data/mockAuditLogs';
import { Command, transition } from '@/lib/workflow';
import { isRealAccount, useSupabaseAuth } from '@/lib/supabase/config';
import { supabaseBrowser } from '@/lib/supabase/browser';
const initial: PortalState = { users: mockUsers, applications: mockApplications, schedules: mockFeeSchedules, audits: mockAuditLogs, notifications: [], currentUserId: null };
// saving: how many changes are still on their way to the server (a bulk action shows it as progress).
const Context = createContext<{ state: PortalState; user?: User; ready: boolean; act: (command: Command) => PortalState; saving: number } | null>(null);

// Workflow steps the database can already save (app/api/workflow/route.ts). In real sign-in mode, after the screen
// updates with the same rules, the step is sent to the server, which checks it again and saves it. If the server
// refuses, a banner says why and the saved requests are loaded again, so the screen never shows unsaved changes.
const SAVED_ON_SERVER = new Set<Command['type']>(['review', 'assess', 'reject', 'readNotifications', 'requestCorrection', 'editApplication', 'resolveCorrection', 'replaceDocument',
  'receiptPhoto', 'onlinePayment', 'verifyPayment', 'returnPayment', 'printClearance', 'download', 'confirm', 'feedback', 'revert', 'inspection', 'fees']);

export function PortalProvider({children}:{children:React.ReactNode}) {
  const [state,setState] = useState<PortalState>(initial); const [ready,setReady] = useState(false); const latest = useRef(state);
  const [serverError,setServerError] = useState('');
  // Changes still on their way to the server. Saves take a few seconds on mobile data: a small "Saving…" note shows
  // meanwhile, and closing the tab before they finish asks first, because closing would drop them.
  const [saving,setSaving] = useState(0);
  useEffect(() => {
    if (!saving) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saving]);
  useEffect(() => {
    try { const saved = sessionStorage.getItem('san-jose-prototype-v2'); if (saved) { const parsed = JSON.parse(saved); if (parsed.users && parsed.applications && parsed.schedules && parsed.audits) { const loaded = { ...parsed, notifications: parsed.notifications ?? [] }; latest.current = loaded; setState(loaded); } } } catch { /* Start with sample records when storage is unavailable. */ }
    setReady(true);
  },[]);
  function commit(next: PortalState) {
    latest.current = next; setState(next);
    try { sessionStorage.setItem('san-jose-prototype-v2', JSON.stringify(next, (key,value) => key === 'url' && !String(value).startsWith('data:') ? undefined : value)); } catch { /* State still works in memory. */ }
  }
  // Saves go to the server one at a time, in the order of the clicks. A request's saved copy is put back on screen only
  // when no newer save for that request is still waiting, so a slow answer never undoes a newer click.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(new Map<string, number>());
  const changedAt = useRef(new Map<string, number>());   // when this screen last changed a request it saves on the server
  function act(command: Command) {
    // A reload from the database (SupabaseSync) is asked for when the page opens and can be answered after clicks on a
    // request were already saved. Its copy then predates those clicks: it would undo them on screen, and the next click
    // would save the old values (Staff's Mark Verified going back to Pending Review; seen in the audit log of
    // SJ-2026-000058). A request this screen changed after the reload was asked for, or is still saving, keeps the
    // screen's copy; the saves' own answers keep it in step with the database.
    if (command.type === 'loadApplications') {
      const asked = command.requestedAt ?? Infinity;
      const busy = new Set(Array.from(waiting.current).filter(([, n]) => n > 0).map(([key]) => key));
      changedAt.current.forEach((at, key) => { if (at >= asked) busy.add(key); });
      if (busy.size) command = { ...command, applications: command.applications.map(a => busy.has(a.reference) ? latest.current.applications.find(x => x.reference === a.reference) ?? a : a) };
    }
    const next = transition(latest.current, command); commit(next);
    // Admin User Management is saved on the server (app/api/users); Staff walk-ins and residents' own profile edits are not this path.
    const adminAccount = command.type === 'user' && latest.current.users.find(u => u.id === latest.current.currentUserId)?.role === 'admin';
    if (useSupabaseAuth && (SAVED_ON_SERVER.has(command.type) || adminAccount) && isRealAccount(latest.current.currentUserId)) {
      const key = ('reference' in command && command.reference) || (command.type === 'revert' && command.data.reference) || (command.type === 'fees' && 'fees') || (command.type === 'user' && 'users') || '*';
      changedAt.current.set(key, Date.now());
      waiting.current.set(key, (waiting.current.get(key) ?? 0) + 1);
      setSaving(n => n + 1);
      queue.current = queue.current.then(() => saveOnServer(command, key)).finally(() => setSaving(n => n - 1));
    }
    return next;
  }
  async function uploadFirst(reference: string, file: UploadedDocument, bucket: string): Promise<UploadedDocument> {
    const dbId = latest.current.applications.find(a => a.reference === reference)?.dbId;
    if (dbId === undefined || !file.url) throw new Error('Please choose the file again.');
    const blob = await (await fetch(file.url)).blob();
    const path = dbId + '/' + Date.now() + '-' + file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
    const { error } = await supabaseBrowser().storage.from(bucket).upload(path, blob, { contentType: file.type, upsert: false });
    if (error) throw new Error('The file could not be uploaded: ' + error.message);
    return { ...file, path, url: undefined };
  }
  async function saveOnServer(command: Command, key: string) {
    const newest = () => { const left = (waiting.current.get(key) ?? 1) - 1; waiting.current.set(key, left); return left === 0; };
    try {
      if (command.type === 'readNotifications') {
        const response = await fetch('/api/notifications', { method: 'POST' });
        if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || 'Your notifications could not be marked as read.');
        newest(); return;
      }
      // Admin Fee Configuration: saved as a new version (app/api/fee-schedules); the answer brings every saved version.
      if (command.type === 'fees') {
        const response = await fetch('/api/fee-schedules', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ schedule: command.schedule }) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'The fee schedule was not saved.');
        if (newest()) commit(transition(latest.current, { type: 'loadSchedules', schedules: body.schedules }));
        setServerError(''); return;
      }
      // Admin User Management (app/api/users); the answer brings every Staff and resident account.
      if (command.type === 'user') {
        const response = await fetch('/api/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: command.user, reason: command.reason }) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'The account was not saved.');
        if (newest()) commit(transition(latest.current, { type: 'loadUsers', users: body.users }));
        setServerError(''); return;
      }
      // A new file (a replaced document or a receipt photo) is uploaded into the request's own folder first; the server
      // then checks it is there.
      if (command.type === 'replaceDocument' && !command.document.path) command = { ...command, document: await uploadFirst(command.reference, command.document, 'application-documents') };
      if (command.type === 'receiptPhoto' && !command.photo.path) command = { ...command, photo: await uploadFirst(command.reference, command.photo, 'receipt-photos') };
      const response = await fetch('/api/workflow', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ command }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'The server did not save this change.');
      if (newest()) commit(transition(latest.current, { type: 'loadApplications', applications: [body.application as Application] }));
      setServerError('');
    } catch (e) {
      waiting.current.set(key, 0);   // the saved data is reloaded below; later saves still go in order
      setServerError('Not saved: ' + (e as Error).message + ' The page now shows what is saved.');
      try {
        if (command.type === 'fees') {
          const response = await fetch('/api/fee-schedules', { cache: 'no-store' });
          const body = await response.json();
          if (response.ok) commit(transition(latest.current, { type: 'loadSchedules', schedules: body.schedules }));
          return;
        }
        if (command.type === 'user') {
          const response = await fetch('/api/users', { cache: 'no-store' });
          const body = await response.json();
          if (response.ok) commit(transition(latest.current, { type: 'loadUsers', users: body.users }));
          return;
        }
        const response = await fetch('/api/applications', { cache: 'no-store' });
        const body = await response.json();
        const role = latest.current.users.find(u => u.id === latest.current.currentUserId)?.role;
        if (response.ok) commit(transition(latest.current, { type: 'loadApplications', applications: body.applications, ...(role === 'resident' ? { replaceOwn: true } : { replaceAll: true }) }));
      } catch { /* The banner already says the change was not saved. */ }
    }
  }
  return <Context.Provider value={{state, user: state.users.find(u => u.id === state.currentUserId && u.status === 'Active'), ready, act, saving}}>
    {serverError && <div role="alert" className="fixed top-0 inset-x-0 z-50 bg-red-50 border-b border-red-200 text-red-800 text-sm px-4 py-3 flex gap-3 items-start justify-between"><span>{serverError}</span><button type="button" className="underline shrink-0" onClick={() => setServerError('')}>Dismiss</button></div>}
    {children}
    {saving > 0 && <div role="status" aria-live="polite" className="saving-note">Saving…</div>}
  </Context.Provider>;
}
export function usePortal() { const context = useContext(Context); if (!context) throw new Error('PortalProvider is required'); return context; }
