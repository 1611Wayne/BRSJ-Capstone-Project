'use client';
import { useState } from 'react';
import { Modal } from './Modal';
import { Field } from './Field';
import { usePortal } from './PortalProvider';
import { confirmsCount, runBulk } from '@/lib/bulk';
import type { Application } from '@/types';

// One reason for all the ticked requests, then the count typed out to confirm. Each request is voided (Admin) or rejected
// (Staff) on its own, exactly like the single action, so each gets its own audit entry. Nothing is deleted.
export function BulkActionModal({ kind, applications: ticked, onClose, onDone }: { kind: 'void' | 'reject'; applications: Application[]; onClose: () => void; onDone: (references: string[]) => void }) {
  const [applications] = useState(ticked);   // fixed when opened: the list on screen changes as each one is saved
  const { act, saving } = usePortal();
  const [reason, setReason] = useState(''), [category, setCategory] = useState<'standard' | 'spam'>('standard'), [typed, setTyped] = useState('');
  const [result, setResult] = useState<{ done: number; failed: { reference: string; message: string }[] }>();
  const count = applications.length, noun = count === 1 ? 'request' : 'requests', verb = kind === 'void' ? 'Void' : 'Reject', past = kind === 'void' ? 'voided' : 'rejected';
  const ready = !!reason.trim() && confirmsCount(typed, count);
  function confirm() {
    if (!ready) return;
    const outcome = runBulk(applications.map(a => a.reference), reference => {
      act(kind === 'void' ? { type: 'revert', data: { reference, action: 'Void Transaction', reason: reason.trim() } } : { type: 'reject', reference, reason: reason.trim(), category });
    });
    setResult(outcome);
    onDone(applications.map(a => a.reference).filter(ref => !outcome.failed.some(f => f.reference === ref)));
  }
  if (result) return <Modal title={verb + ' ' + noun} onClose={onClose}>
    <p role="status" className="text-sm mt-4">{result.done} {result.done === 1 ? 'request' : 'requests'} {past}.{result.failed.length ? ' ' + result.failed.length + ' could not be ' + past + ':' : ''}</p>
    {result.failed.length > 0 && <ul className="text-xs mt-2 list-disc pl-5 max-h-40 overflow-y-auto">{result.failed.map(f => <li key={f.reference}><strong>{f.reference}</strong>: {f.message}</li>)}</ul>}
    {saving > 0 ? <p className="text-sm mt-4 font-semibold text-amber-800" aria-live="polite">Saving on the server: {saving} left. Keep this page open until it finishes.</p> : <p className="text-sm mt-4 text-slate-600" aria-live="polite">All changes are saved. Each one is in the audit trail with your reason.</p>}
    <div className="flex justify-end mt-5"><button type="button" className="primary-btn" onClick={onClose}>Close</button></div>
  </Modal>;
  return <Modal title={verb + ' ' + count + ' ' + noun} onClose={onClose}>
    <p className="text-sm mt-4">{kind === 'void'
      ? 'Each request will be marked Void. Nothing is deleted: the records, files and history stay, and each void is recorded in the audit trail with this reason. Each Applicant is notified with this reason.'
      : 'Each request will be marked Rejected. Each Applicant is notified with this reason and can ask for a correction from their application page.'}</p>
    <p className="text-xs text-slate-600 mt-3">{applications.slice(0, 5).map(a => a.reference).join(', ')}{count > 5 ? ' and ' + (count - 5) + ' more' : ''}</p>
    <form className="mt-5 space-y-4" onSubmit={e => { e.preventDefault(); confirm(); }}>
      {kind === 'reject' && <Field label="Rejection category"><select className="select-field" value={category} onChange={e => setCategory(e.target.value as 'standard' | 'spam')}><option value="standard">Standard</option><option value="spam">Spam / abuse</option></select></Field>}
      <Field label={(kind === 'void' ? 'Reason for voiding' : 'Reason for rejection') + ' (same for all) *'}><textarea required className="textarea-field min-h-[90px]" value={reason} onChange={e => setReason(e.target.value)} placeholder={kind === 'void' ? 'For example: Unpaid for over 30 days' : 'For example: Duplicate submission'} /></Field>
      <Field label={'Type ' + count + ' to confirm *'}><input className="text-field" inputMode="numeric" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} /></Field>
      <div className="flex justify-end gap-2 flex-wrap"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded px-4 py-2 text-sm font-semibold" disabled={!ready}>{verb} {count} {noun}</button></div>
    </form>
  </Modal>;
}
