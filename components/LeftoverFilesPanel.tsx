'use client';
// Admin: delete uploaded files that no request or account points to any more (replaced earlier, or never saved).
import { useState } from 'react';
import { DRAFT_DAYS, LEFTOVER_HOURS } from '@/lib/fileRemoval';
import { isRealAccount, useSupabaseAuth } from '@/lib/supabase/config';
import { usePortal } from './PortalProvider';

export function LeftoverFilesPanel() {
  const { user } = usePortal();
  const [preview, setPreview] = useState<{ files: number; validIds: number }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (user?.role !== 'admin') return null;
  const available = useSupabaseAuth && isRealAccount(user?.id);
  async function call(action: 'preview' | 'remove') {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/admin/leftover-files', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ action, ...(action === 'remove' ? { expected: preview?.files } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'The files could not be checked.');
      if (action === 'preview') setPreview(body);
      else { setPreview(undefined); setMessage(`Deleted ${body.removed} leftover file${body.removed === 1 ? '' : 's'}${body.failed ? `; ${body.failed} could not be deleted (run it again)` : ''}.`); }
    } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  }
  return <div className="flex flex-col gap-3 items-start w-full">
    <button type="button" className="secondary-btn" disabled={!available || busy} onClick={() => call('preview')}>{!available ? 'Not available in sample mode' : 'Check for leftover files'}</button>
    {preview && <p className="text-xs text-slate-700" aria-live="polite"><strong>{preview.files}</strong> leftover file{preview.files === 1 ? '' : 's'}{preview.validIds ? `, ${preview.validIds} of them valid IDs` : ''}.</p>}
    {preview && preview.files > 0 && <button type="button" className="primary-btn" disabled={busy} onClick={() => call('remove')}>Delete {preview.files} file{preview.files === 1 ? '' : 's'}</button>}
    {message && <p role="status" className="text-xs text-slate-700">{message}</p>}
    <p className="text-xs text-slate-500">A leftover is a file that no request or account uses, uploaded more than {LEFTOVER_HOURS} hours ago. Replaced files are now deleted at once, and drafts not edited for {DRAFT_DAYS} days are removed daily.</p>
  </div>;
}
