import Link from "next/link";
import {redirect} from "next/navigation";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {createAdminClient} from "@/lib/supabase/admin";
import {AgentApprovalActions} from "@/components/buildpulse/AgentApprovalActions";
export const dynamic="force-dynamic";
export const metadata={title:"Agent proposals | BuildPulse",robots:{index:false,follow:false}};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Item={id:string;requested_at:string;agent_code:string;agent_name:string;action_key:string;risk_level:string;run_state:string};
export default async function AgentReview({searchParams}:{searchParams:Promise<{agent?:string;afterAt?:string;afterId?:string}>}){
 const auth=await requireBuildPulseWorkforce(["founder","admin"]);
 if(!auth.ok)redirect(auth.reason==="mfa_required"?"/auth/mfa?next=/workforce/agent-review":"/auth?next=/workforce/agent-review");
 const active=process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL==="1";
 const q=await searchParams;
 const code=typeof q.agent==="string"&&/^[a-z0-9-]{1,100}$/.test(q.agent)?q.agent:null;
 const afterId=typeof q.afterId==="string"&&uuid.test(q.afterId)?q.afterId:null;
 // Preserve sub-millisecond precision of PostgreSQL cursor timestamps.
 const afterAt=typeof q.afterAt==="string"&&q.afterAt.length<50&&Number.isFinite(Date.parse(q.afterAt))?q.afterAt:null;
 const db=createAdminClient();
 let items:Item[]=[],metrics:any=null,unavailable=false;
 if(active&&db){
  try{
   const [listed,stats]=await Promise.all([db.rpc("bp_agent_review_list",{p_actor:auth.userId,p_code:code,p_after_at:afterId&&afterAt?afterAt:null,p_after_id:afterId&&afterAt?afterId:null,p_limit:25}),db.rpc("bp_agent_approval_metrics")]);
   if(listed.error||stats.error||listed.data?.kind!=="listed"||!Array.isArray(listed.data.items)||!Number.isSafeInteger(stats.data?.pending))unavailable=true;
   else{items=listed.data.items;metrics=stats.data}
  }catch{unavailable=true}
 }else if(active)unavailable=true;
 const last=items.at(-1);
 const link=(agent:string|null,at?:string,id?:string)=>{const params=new URLSearchParams();if(agent)params.set("agent",agent);if(at&&id){params.set("afterAt",at);params.set("afterId",id)}return "/workforce/agent-review"+(params.size?"?"+params.toString():"")};
 return <main className="mx-auto max-w-[1440px] px-5 py-12">
 <Link href="/workforce/control" className="text-sm font-bold underline">Control plane</Link>
 <h1 className="mt-5 text-4xl font-black">Agent proposal review</h1>
 <p className="mt-3 max-w-3xl leading-7">Decisions apply only to the exact proposal reviewed. Approval does not execute an action. A stale proposal can be expired individually with a documented reason; records are retained.</p>
 {!active?<p role="status" className="mt-6 rounded-lg border p-4">Atomic agent controls are not enabled.</p>:unavailable?<p role="alert" className="mt-6 rounded-lg border p-4">Review inventory unavailable. No decisions can be recorded here.</p>:<>
 <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{[["Pending",metrics.pending],["Older than 7 days",metrics.pending_over_7_days],["Awaiting approval",metrics.awaiting_approval],["Approved, unexecuted",metrics.approved_unexecuted]].map(([label,value])=><div key={label} className="rounded-lg border p-4"><dt className="text-sm">{label}</dt><dd className="text-2xl font-black">{Number.isSafeInteger(value)?value:"Unavailable"}</dd></div>)}</dl>
 <div className="mt-6 flex flex-wrap gap-2"><Link className="rounded border px-3 py-2 text-sm" href={link(null)}>All agents</Link>{Array.isArray(metrics.pending_by_agent)&&metrics.pending_by_agent.map((a:any)=><Link key={a.code} className="rounded border px-3 py-2 text-sm" href={link(a.code)}>{a.code} · {a.pending}</Link>)}</div>
 <h2 className="mt-8 text-xl font-black">{code??"All agents"} — oldest pending proposals</h2>
 <div className="mt-4 grid gap-4 lg:grid-cols-2">{items.map(x=><article key={x.id} className="rounded-xl border bg-white p-4 text-slate-950"><h3 className="font-bold">{x.agent_name}</h3><p className="mt-1 text-xs">{x.risk_level} · {x.action_key} · {x.requested_at}</p>{x.run_state==="awaiting_approval"?<AgentApprovalActions approvalId={x.id}/>:<p className="mt-2 text-sm">Inconsistent run state; reconciliation required.</p>}</article>)}</div>
 {!items.length&&<p className="mt-4">No pending records in this page.</p>}
 {last&&items.length===25&&<Link className="mt-6 inline-block rounded border px-4 py-2 font-bold" href={link(code,last.requested_at,last.id)}>Next 25 proposals</Link>}
 </>}
 </main>
}
