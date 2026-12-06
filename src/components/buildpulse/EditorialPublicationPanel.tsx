"use client";
import {useEffect,useState,useRef,type FormEvent} from "react";
import {validateEditorialReview,reviewResponseConfirmed} from "@/lib/buildpulse/editorial-review-policy";
type Item={id:string;label:string};
type Detail={id:string;revision:string;title:string;summary:string;body:string;original:unknown;sections:unknown;evidence:unknown};
type Kind="article"|"translation";
type State="idle"|"loading"|"ready"|"error"|"saving";
const endpoint=(kind:Kind)=>kind==="article"?"/api/workforce/articles/release":"/api/workforce/localization/versions";
function text(v:unknown){return typeof v==="string"?v:""}
function detailFrom(kind:Kind,id:string,b:any):Detail{
 const a=kind==="article"?b?.article:b?.version;
 if(!a||b.ok!==true||(kind==="article"?a.id:a.job_id)!==id)throw Error("record_unavailable");
 const revision=kind==="article"?b.revision:a.article_revision;
 const payload=kind==="article"?a:a.payload;
 const body=text(kind==="article"?a.body_markdown:payload?.body_text);
 if(!/^[a-f0-9]{64}$/.test(revision)||!body.trim()||(kind==="translation"&&!text(b.original?.body_markdown).trim()))throw Error("record_incomplete");
 return {id,revision,title:text(kind==="article"?a.headline:payload?.title),summary:text(kind==="article"?a.dek:payload?.summary),body,original:kind==="translation"?b.original:null,sections:kind==="article"?{key_facts:a.key_facts,why_it_matters:a.why_it_matters,context:a.context}:{key_facts:payload?.provenance?.key_facts,why_it_matters:payload?.provenance?.why_it_matters,context:payload?.provenance?.context},evidence:kind==="article"?b.evidence:payload?.provenance};
}
export function EditorialPublicationPanel({kind}:{kind:Kind}){
 const [items,setItems]=useState<Item[]>([]),[detail,setDetail]=useState<Detail|null>(null),[state,setState]=useState<State>("idle"),[message,setMessage]=useState(""),[notes,setNotes]=useState(""),[decision,setDecision]=useState<"publish"|"approve"|"reject">(kind==="article"?"publish":"approve");
 const generation=useRef(0),saving=useRef(false);
 const active=useRef<AbortController|null>(null);
 function start(){active.current?.abort();active.current=new AbortController();return {id:++generation.current,signal:active.current.signal}}
 useEffect(()=>()=>{generation.current++;active.current?.abort()},[]);
 async function refresh(){
  if(saving.current)return;
  const request=start();setDetail(null);setItems([]);setNotes("");setMessage("");setState("loading");
  try{
   const r=await fetch(endpoint(kind),{cache:"no-store",signal:request.signal}),b=await r.json();
   if(!r.ok||b.ok!==true)throw Error("inventory_unavailable");
   const list=kind==="article"?b.articles:b.versions;
   if(!Array.isArray(list))throw Error("invalid_inventory");
   if(generation.current!==request.id)return;
   setItems(list.map((x:any)=>kind==="article"?{id:x.id,label:text(x.headline)||x.id}:{id:x.job_id,label:text(x.locale).toUpperCase()+" · "+text(x.story_id)}));
   setState("ready");
  }catch{if(generation.current===request.id){setState("error");setMessage("Review inventory could not be loaded. No decision has been made.")}}
 }
 async function select(id:string){
  if(saving.current)return;
  const request=start();setDetail(null);setNotes("");setState("loading");setMessage("");
  try{
   const r=await fetch(endpoint(kind)+"?id="+encodeURIComponent(id),{cache:"no-store",signal:request.signal}),b=await r.json();
   if(!r.ok)throw Error("review_unavailable");
   const d=detailFrom(kind,id,b);
   if(generation.current===request.id){setDetail(d);setState("ready")}
  }catch{if(generation.current===request.id){setState("error");setMessage("This record cannot be reviewed. Refresh the inventory.")}}
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(saving.current||!detail)return;
  const input={...(kind==="article"?{articleId:detail.id}:{versionId:detail.id}),revision:detail.revision,notes,decision};
  const checked=validateEditorialReview(input,kind);
  if(!checked){setMessage("Enter a review note and select a valid decision.");return}
  saving.current=true;setState("saving");setMessage("");
  try{
   const r=await fetch(endpoint(kind),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)}),b=await r.json();
   if(!r.ok||!reviewResponseConfirmed(b,checked,kind))throw Error("decision_unconfirmed");
   setItems(old=>old.filter(x=>x.id!==detail.id));setDetail(null);setNotes("");setState("ready");
   setMessage(kind==="article"?"Publication confirmed. Translation queue: "+text(b.translationQueue?.state):"Translation decision confirmed: "+text(b.state));
  }catch{setDetail(null);setState("error");setMessage("Decision could not be confirmed. Refresh before attempting another decision.")}
  finally{saving.current=false}
 }
 return <section className="rounded-2xl border bg-white p-5 text-slate-950">
 <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-black">{kind==="article"?"Original reports":"Full translation versions"}</h2><button type="button" disabled={state==="saving"||state==="loading"} onClick={refresh} className="rounded-lg border px-4 py-2 font-bold disabled:opacity-50">Load review queue</button></div>
 <p role="status" aria-live="polite" className="mt-3 text-sm">{message|| (state==="loading"?"Loading…":state==="ready"&&!items.length?"No pending records in this batch.":"Review the exact text and evidence before deciding.")}</p>
 <div className="mt-4 max-h-64 space-y-1 overflow-y-auto">{items.map(x=><button key={x.id} type="button" disabled={state==="saving"} onClick={()=>select(x.id)} className="block w-full rounded-lg border p-3 text-left text-sm hover:bg-slate-50">{x.label}</button>)}</div>
 {detail&&<form onSubmit={submit} className="mt-6 space-y-4 border-t pt-5">
 <h3 className="text-2xl font-black">{detail.title}</h3><p>{detail.summary}</p>
 <div className="max-h-[540px] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-4 leading-7">{detail.body}</div>
 <details open><summary className="cursor-pointer font-bold">Additional article sections</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm">{JSON.stringify(detail.sections,null,2)}</pre></details>
 {kind==="translation"&&<details open><summary className="cursor-pointer font-bold">Compare with exact original article</summary><pre className="max-h-[540px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-4 text-sm">{JSON.stringify(detail.original,null,2)}</pre></details>}
 <details><summary className="cursor-pointer font-bold">Evidence and provenance</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(detail.evidence,null,2)}</pre></details>
 <p className="break-all text-xs">Revision: {detail.revision}</p>
 {kind==="translation"&&<label className="block">Decision<select className="ml-3 rounded border p-2" value={decision} onChange={e=>setDecision(e.target.value==="reject"?"reject":"approve")} disabled={state==="saving"}><option value="approve">Approve translation</option><option value="reject">Reject translation</option></select></label>}
 <label className="block font-semibold">Review notes<textarea className="mt-2 w-full rounded-lg border p-3" value={notes} onChange={e=>setNotes(e.target.value)} required minLength={2} maxLength={2000} disabled={state==="saving"}/></label>
 <button className="rounded-lg bg-slate-950 px-5 py-3 font-bold text-white disabled:opacity-50" disabled={state==="saving"||notes.trim().length<2} type="submit">{state==="saving"?"Recording decision…":kind==="article"?"Publish this exact revision":decision==="approve"?"Approve this exact translation":"Reject this exact translation"}</button>
 </form>}
 </section>
}
