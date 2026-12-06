"use client";
import {useEffect,useRef,useState} from "react";
type Metrics={states:Record<string,number>;due:number;expired_leases:number;oldest_due_at:string|null;last_scan_at:string|null;observed_at:string};
const states=["queued","running","retry","completed","skipped","superseded","dead"];
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
function parseMetrics(v:unknown):Metrics|null{
 if(!v||typeof v!=="object"||Array.isArray(v))return null;
 const m=v as Record<string,unknown>;
 if(!m.states||typeof m.states!=="object"||Array.isArray(m.states)||!Object.entries(m.states).every(([k,n])=>states.includes(k)&&count(n))||!count(m.due)||!count(m.expired_leases)||typeof m.observed_at!=="string"||!Number.isFinite(Date.parse(m.observed_at)))return null;
 const validDate=(x:unknown)=>x===null||typeof x==="string"&&Number.isFinite(Date.parse(x));
 if(!validDate(m.oldest_due_at)||!validDate(m.last_scan_at))return null;
 return m as Metrics;
}
export function ReportingQueueStatus(){
 const [metrics,setMetrics]=useState<Metrics|null>(null),[state,setState]=useState<"idle"|"loading"|"ready"|"disabled"|"error">("idle");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort()},[]);
 async function load(){
  active.current?.abort();const c=new AbortController();active.current=c;setState("loading");setMetrics(null);
  try{
   const r=await fetch("/api/workforce/articles/queue",{cache:"no-store",signal:c.signal}),b=await r.json();
   if(c.signal.aborted)return;
   if(!r.ok||b.ok!==true)throw Error("unavailable");
   if(b.enabled===false){setState("disabled");return}
   const m=parseMetrics(b.metrics);if(b.enabled!==true||!m)throw Error("invalid_metrics");
   setMetrics(m);setState("ready");
  }catch{if(!c.signal.aborted)setState("error")}
 }
 return <section className="mt-8 rounded-2xl border bg-white p-5 text-slate-950">
 <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-black">Reporting queue health</h2><button type="button" onClick={load} disabled={state==="loading"} className="rounded-lg border px-4 py-2 font-bold disabled:opacity-50">Refresh</button></div>
 <p role="status" className="mt-3 text-sm">{state==="idle"?"Load current operational counts.":state==="loading"?"Loading…":state==="disabled"?"Durable reporting is not enabled.":state==="error"?"Queue metrics unavailable.":metrics?"Observed "+new Date(metrics.observed_at).toISOString():""}</p>
 {metrics&&<><dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{states.map(s=><div className="rounded-lg bg-slate-50 p-3" key={s}><dt className="text-sm capitalize">{s}</dt><dd className="text-2xl font-black">{metrics.states[s]??0}</dd></div>)}<div className="rounded-lg bg-slate-50 p-3"><dt className="text-sm">Due now</dt><dd className="text-2xl font-black">{metrics.due}</dd></div><div className="rounded-lg bg-slate-50 p-3"><dt className="text-sm">Expired leases</dt><dd className="text-2xl font-black">{metrics.expired_leases}</dd></div></dl><p className="mt-4 text-sm">Last scan: {metrics.last_scan_at?new Date(metrics.last_scan_at).toISOString():"not recorded"} · Oldest due: {metrics.oldest_due_at?new Date(metrics.oldest_due_at).toISOString():"none"}</p><p className="mt-2 text-xs">Completed reporting jobs are drafts prepared for editorial review; this count is not a publication count.</p></>}
 </section>
}
