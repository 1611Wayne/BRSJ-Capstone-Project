'use client';
import { useEffect, useState } from 'react';import { usePortal } from '@/components/PortalProvider';import { StatusBadge } from '@/components/StatusBadge';import { ReversionModal } from '@/components/ReversionModal';import { ReportTable } from '@/components/ReportTable';import { Field,Notice } from '@/components/Field';import { dateLabel } from '@/lib/workflow';
import { Pager } from '@/components/Pager';import { PageCheckbox, RowCheckbox, SelectionBar } from '@/components/BulkSelection';import { BulkActionModal } from '@/components/BulkActionModal';import { clearanceTypes } from '@/data/clearanceTypes';import { BULK_VOID_STATUSES, bulkVoidable } from '@/lib/bulk';
import type { ApplicationStatus } from '@/types';
const PAGE_SIZE=50;
const statuses:ApplicationStatus[]=['Pending Assessment','Under Review','Awaiting OR','For Checking','Ready for Download','Closed - Cleared','Rejected','Void'];
export default function TransactionReversion(){
 const {state,act}=usePortal();const [reference,setReference]=useState(''),[q,setQ]=useState(''),[message,setMessage]=useState('');
 // Filters, pages, and the ticks for a bulk void (unfinished requests only: lib/bulk.ts).
 const [status,setStatus]=useState(''),[type,setType]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[page,setPage]=useState(1);
 const [selected,setSelected]=useState<Set<string>>(new Set()),[voiding,setVoiding]=useState(false);
 // Opened from a correction request (D10): ?reference=... opens that request's reversion form.
 useEffect(()=>{const ref=new URLSearchParams(window.location.search).get('reference');if(ref){setReference(ref);setQ(ref);}},[]);
 const filter=(set:(v:string)=>void)=>(v:string)=>{set(v);setPage(1);};
 const selectedApp=state.applications.find(a=>a.reference===reference);
 const rows=state.applications.filter(a=>a.status!=='Draft'&&(!status||a.status===status)&&(!type||a.clearanceType===type)&&(!from||a.dateRequested.slice(0,10)>=from)&&(!to||a.dateRequested.slice(0,10)<=to)&&[a.reference,a.applicant,a.clearanceType].join(' ').toLowerCase().includes(q.toLowerCase()));
 const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE)),current=Math.min(page,pages),shown=rows.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE);
 const voidable=rows.filter(bulkVoidable),chosen=voidable.filter(a=>selected.has(a.reference));
 return <div className="p-5 md:p-8"><h1 className="text-[27px] font-bold text-brand-ink">Transaction Reversion</h1><p className="text-[13px] mt-1 text-slate-600">Manage and correct historical transaction records.</p>{message&&<Notice>{message}</Notice>}
  <div className="content-card mt-8 p-5">
   <div className="flex gap-4 flex-wrap justify-between items-center"><h2 className="text-xl font-bold">Recent Transactions</h2><Field label="Search applicant or ID"><input className="text-field" value={q} onChange={e=>filter(setQ)(e.target.value)} placeholder="Search applicant or ID..."/></Field></div>
   <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
    <Field label="Status"><select className="select-field" value={status} onChange={e=>filter(setStatus)(e.target.value)}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</select></Field>
    <Field label="Clearance Type"><select className="select-field" value={type} onChange={e=>filter(setType)(e.target.value)}><option value="">All clearance types</option>{clearanceTypes.map(c=><option key={c.id}>{c.name}</option>)}</select></Field>
    <Field label="Requested from"><input type="date" className="text-field" value={from} max={to||undefined} onChange={e=>filter(setFrom)(e.target.value)}/></Field>
    <Field label="Requested to"><input type="date" className="text-field" value={to} min={from||undefined} onChange={e=>filter(setTo)(e.target.value)}/></Field>
   </div>
   <SelectionBar references={voidable.map(a=>a.reference)} selected={selected} onChange={setSelected} noun="that can be voided" action="Void selected" onAction={()=>setVoiding(true)}/>
   <p className="text-xs text-slate-500 mt-2">Bulk void covers unfinished requests ({BULK_VOID_STATUSES.join(', ')}). Void an issued clearance one at a time with Revert.</p>
   <div className="mt-4"><PageCheckbox references={shown.filter(bulkVoidable).map(a=>a.reference)} selected={selected} onChange={setSelected}/>
    <div className="mt-2"><ReportTable cards headers={['Reference No.','Applicant','Clearance Type','Staff Encoder','Date','Status','Action']} rows={shown.map(a=>[<span key="ref" className="whitespace-nowrap">{bulkVoidable(a)&&<RowCheckbox reference={a.reference} selected={selected} onChange={setSelected}/>}{a.reference}</span>,a.applicant,a.clearanceType,a.staffEncoder||'Resident',dateLabel(a.dateRequested),<StatusBadge key="status" status={a.status}/>,<button key="action" className="secondary-btn !px-3 !py-1" onClick={()=>setReference(a.reference)}>Revert</button>])}/></div>
    <Pager page={current} pages={pages} total={rows.length} size={PAGE_SIZE} label="requests" onPage={p=>{setPage(p);window.scrollTo({top:0,behavior:'smooth'});}}/>
   </div>
  </div>
  {selectedApp&&<ReversionModal application={selectedApp} onClose={()=>setReference('')} onConfirm={data=>{act({type:'revert',data});setMessage('Transaction updated. The original and changed values are recorded in the audit trail.');}}/>}
  {voiding&&<BulkActionModal kind="void" applications={chosen} onClose={()=>setVoiding(false)} onDone={refs=>{setSelected(new Set());setMessage(refs.length+' '+(refs.length===1?'request':'requests')+' voided. Each Applicant was notified, and each one is recorded in the audit trail with your reason.');}}/>}
 </div>;
}
