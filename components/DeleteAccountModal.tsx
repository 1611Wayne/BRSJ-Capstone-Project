'use client';
// Admin > User Management > Delete Account: shows what will be deleted, asks why and for the word DELETE, then removes
// a resident account with its requests and files (/api/admin/delete-account). With sample data it only leaves the list.
import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { ErrorMessage, Field } from './Field';
import { usePortal } from './PortalProvider';
import { CONFIRM_WORD, accountRemovalBlocker } from '@/lib/fileRemoval';
import { fullName } from '@/data/mockUsers';
import type { User } from '@/types';

type Plan = { requests: { reference: string; status: string }[]; validIds: number | null; otherFiles: number | null; blocker: string };

export function DeleteAccountModal({ account, real, onClose, onDeleted }: { account: User; real: boolean; onClose: () => void; onDeleted: (message: string) => void }) {
  const { state } = usePortal();
  const [plan, setPlan] = useState<Plan>();
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function call(body: Record<string, unknown>) {
    const response = await fetch('/api/admin/delete-account', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ residentId: account.id, ...body }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The account could not be checked.');
    return data;
  }
  useEffect(() => {
    if (!real) {
      const own = state.applications.filter(a => a.residentId === account.id);
      const requests = own.map(a => ({ reference: a.reference, status: a.status, hasClearance: !!a.clearance, hasOr: !!a.receipt?.orNumber }));
      setPlan({ requests, validIds: null, otherFiles: null, blocker: accountRemovalBlocker(account.role, requests) });
      return;
    }
    let cancelled = false;
    call({ action: 'preview' }).then(data => { if (!cancelled) setPlan(data); }).catch(e => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
    // The account and the mode do not change while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function remove() {
    setBusy(true); setError('');
    try {
      if (real) await call({ action: 'delete', reason: reason.trim(), confirm });
      onDeleted(`${fullName(account) || 'The account'} was deleted.`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <Modal title="Delete Account" onClose={onClose}>
    <div className="mt-4 space-y-4 text-sm">
      {!plan && !error && <p role="status">Checking what this account has…</p>}
      {plan?.blocker && <p className="text-amber-800">{plan.blocker}</p>}
      {plan && !plan.blocker && <>
        <p>This permanently deletes {fullName(account) || 'this account'}&apos;s account. It cannot be undone, and they would have to register again.</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>{plan.requests.length ? `${plan.requests.length} request(s): ${plan.requests.map(r => r.reference + ' (' + r.status + ')').join(', ')}` : 'No requests'}</li>
          {plan.validIds !== null && <li>{plan.validIds} valid ID file(s) and {plan.otherFiles} request file(s)</li>}
        </ul>
        <p className="text-xs text-slate-600">The Audit Trail keeps its entries. Copies already downloaded (database export, files ZIP) are not affected; delete those by hand.</p>
        <Field label="Reason *"><input className="text-field" maxLength={300} value={reason} onChange={e => setReason(e.target.value)} placeholder="For example: test registration with a real ID"/></Field>
        <Field label={`Type ${CONFIRM_WORD} to confirm *`}><input className="text-field" autoComplete="off" value={confirm} onChange={e => setConfirm(e.target.value)}/></Field>
      </>}
      <ErrorMessage message={error}/>
      <div className="flex justify-end gap-2">
        <button type="button" className="secondary-btn" onClick={onClose}>{plan?.blocker ? 'Close' : 'Cancel'}</button>
        {plan && !plan.blocker && <button type="button" className="primary-btn" disabled={busy || !reason.trim() || confirm !== CONFIRM_WORD} onClick={() => void remove()}>{busy ? 'Deleting…' : 'Delete Permanently'}</button>}
      </div>
    </div>
  </Modal>;
}
