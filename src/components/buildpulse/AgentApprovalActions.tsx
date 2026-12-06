"use client";
import {useRef,useState,useEffect} from "react";
import {useRouter} from "next/navigation";
import {parseAgentDecision,confirmedAgentDecision,validReviewDetail,staleAgentProposal} from "@/lib/buildpulse/agent-review-policy";
type Detail={revision:string;proposal:{summary:string;requested_at:string;proposed_actions:unknown[];risk_level:string}};
export function AgentApprovalActions({approvalId}:{approvalId:string}){
 const router=useRouter(),[detail,setDetail]=useState<Detail|null>(null),[notes,setNotes]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>{controller.current?.abort()},[]);
 async function load(){
  if(active.current)return;
  active.current=true;setBusy(true);setMessage("");setDetail(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/workforce/agents/approvals?id="+encodeURIComponent(approvalId),{cache:"no-store",signal:c.signal});
   const b=await r.json();
   if(!r.ok||!validReviewDetail(b,approvalId))throw Error("Review unavailable");
   setDetail(b);setNotes("");
  }catch{if(!c.signal.aborted)setMessage("Exact proposal could not be loaded. No decision made.")}
  finally{active.current=false;setBusy(false)}
 }
 async function act(decision:"approve"|"reject"|"expire"){
  if(active.current||!detail)return;
  const input=parseAgentDecision({approvalId,revision:detail.revision,decision,notes});
  if(!input)return;
  active.current=true;setBusy(true);setMessage("");
  try{
   const r=await fetch("/api/workforce/agents/approvals",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)});
   const b=await r.json();
   if(!r.ok||!confirmedAgentDecision(b,input))throw Error("Decision not confirmed");
   setMessage("Decision recorded. No action was executed.");setDetail(null);router.refresh();
  }catch{setDetail(null);setMessage("Decision not confirmed. Reload the exact proposal before retrying.")}
  finally{active.current=false;setBusy(false)}
 }
 return <div className="mt-3 grid gap-3">
 <button type="button" disabled={busy} onClick={load} className="rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-50">Load exact proposal</button>
 <p role="status" className="text-sm">{message}</p>
 {detail&&<><p className="whitespace-pre-wrap break-words text-sm leading-6">{detail.proposal.summary}</p>
 <details><summary className="font-bold">Proposed actions (not executed)</summary><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(detail.proposal.proposed_actions,null,2)}</pre></details>
 <p className="break-all text-xs">Revision: {detail.revision} · {detail.proposal.risk_level}</p>
 <label className="text-sm font-bold">Decision note<textarea value={notes} onChange={e=>setNotes(e.target.value)} disabled={busy} maxLength={2000} className="mt-1 min-h-20 w-full rounded-lg border p-2 text-sm"/></label>
 <div className="flex flex-wrap gap-2"><button type="button" disabled={busy||notes.trim().length<2} onClick={()=>act("approve")} className="rounded-lg bg-[#0b6b63] px-3 py-2 text-xs font-black text-white disabled:opacity-40">Approve proposal only</button><button type="button" disabled={busy||notes.trim().length<2} onClick={()=>act("reject")} className="rounded-lg border px-3 py-2 text-xs font-black disabled:opacity-40">Reject</button>{staleAgentProposal(detail.proposal.requested_at)&&<button type="button" disabled={busy||notes.trim().length<2} onClick={()=>act("expire")} className="rounded-lg border px-3 py-2 text-xs font-black disabled:opacity-40">Expire stale proposal</button>}</div></>}
 </div>
}
