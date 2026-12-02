'use client';
import { useState } from 'react';import { Star } from 'lucide-react';import { usePortal } from './PortalProvider';import { FeedbackModal } from './FeedbackModal';import type { Application } from '@/types';
// The Applicant can rate a closed request later: after skipping the pop-up at Confirm Receipt, or when Staff confirmed
// the release at the counter (the Applicant never saw the pop-up then). Same pop-up and same 'feedback' command, once per request.
export function RateService({a}:{a:Application}){
 const {user,act}=usePortal();const [open,setOpen]=useState(false);
 if(user?.role!=='resident'||a.residentId!==user.id||!a.confirmation)return null;
 if(a.feedback)return <p className="text-sm mt-5 flex items-center gap-1.5 flex-wrap">You rated this service <span className="font-semibold">{a.feedback.rating} out of 5</span><Star size={15} className="fill-amber-400 text-amber-500"/>Thank you for your feedback.</p>;
 return <div className="mt-5 flex items-center gap-3 flex-wrap"><button type="button" className="secondary-btn flex items-center gap-2" onClick={()=>setOpen(true)}><Star size={16}/>Rate this service</button><span className="text-xs text-slate-500">Tell us how this request went. It takes a few seconds.</span>
  {open&&<FeedbackModal onClose={()=>setOpen(false)} onSubmit={(rating,comment)=>{act({type:'feedback',reference:a.reference,rating,comment});setOpen(false);}}/>}</div>;
}
