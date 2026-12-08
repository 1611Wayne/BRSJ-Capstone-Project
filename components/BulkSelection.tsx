'use client';
import { BULK_LIMIT } from '@/lib/bulk';

// Ticking requests for a bulk action. Only requests the action applies to get a tick box. The action takes only the ticked
// requests that still match the filters on screen, so a tick hidden by a later filter is never acted on.
type Selection = { selected: Set<string>; onChange: (next: Set<string>) => void };

export function RowCheckbox({ reference, selected, onChange }: Selection & { reference: string }) {
  return <input type="checkbox" className="mr-2 align-middle h-4 w-4" aria-label={'Select ' + reference} checked={selected.has(reference)}
    onChange={e => { const next = new Set(selected); if (e.target.checked) next.add(reference); else next.delete(reference); onChange(next); }} />;
}

export function PageCheckbox({ references, selected, onChange }: Selection & { references: string[] }) {
  if (!references.length) return null;
  const all = references.every(r => selected.has(r));
  return <label className="no-print flex items-center gap-2 text-xs px-4 pt-3"><input type="checkbox" className="h-4 w-4" checked={all}
    onChange={() => { const next = new Set(selected); references.forEach(r => all ? next.delete(r) : next.add(r)); onChange(next); }} />Select this page ({references.length})</label>;
}

// "N selected", select all matching (up to BULK_LIMIT), clear, and the action button.
export function SelectionBar({ references, selected, onChange, noun, action, onAction }: Selection & { references: string[]; noun: string; action: string; onAction: () => void }) {
  const chosen = references.filter(r => selected.has(r));
  if (!references.length && !chosen.length) return null;
  const over = chosen.length > BULK_LIMIT, allChosen = chosen.length >= Math.min(references.length, BULK_LIMIT);
  return <div className="no-print mt-4 flex flex-wrap items-center gap-3 border border-brand-border bg-brand-soft px-4 py-3 text-sm" role="region" aria-label="Bulk actions">
    <span className="font-semibold">{chosen.length} selected</span>
    {!allChosen && <button type="button" className="underline text-brand-primary" onClick={() => onChange(new Set(references.slice(0, BULK_LIMIT)))}>
      {references.length > BULK_LIMIT ? `Select the first ${BULK_LIMIT} of ${references.length} ${noun}` : `Select all ${references.length} ${noun}`}</button>}
    {chosen.length > 0 && <button type="button" className="underline text-brand-primary" onClick={() => onChange(new Set())}>Clear</button>}
    {over && <span className="text-xs text-red-700">Up to {BULK_LIMIT} at a time.</span>}
    <button type="button" className="ml-auto bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded px-4 py-2 text-sm font-semibold" disabled={!chosen.length || over} onClick={onAction}>{action}{chosen.length ? ' (' + chosen.length + ')' : ''}</button>
  </div>;
}
