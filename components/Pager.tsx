'use client';
// Previous / Next under a long list (same look as the request lists' pager). "label" names the items: "entries".
export function Pager({ page, pages, total, size, label, onPage }: { page: number; pages: number; total: number; size: number; label: string; onPage: (page: number) => void }) {
  if (total <= size) return null;
  const first = (page - 1) * size + 1, last = Math.min(page * size, total);
  return <div className="no-print py-3 flex justify-between items-center flex-wrap text-xs gap-3">
    <span>{first.toLocaleString()}–{last.toLocaleString()} of {total.toLocaleString()} {label}</span>
    <div className="flex items-center gap-2">
      <button type="button" className="secondary-btn !p-2" disabled={page === 1} onClick={() => onPage(1)} aria-label="First page">«</button>
      <button type="button" className="secondary-btn !p-2" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="secondary-btn !p-2" disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
      <button type="button" className="secondary-btn !p-2" disabled={page === pages} onClick={() => onPage(pages)} aria-label="Last page">»</button>
    </div>
  </div>;
}
