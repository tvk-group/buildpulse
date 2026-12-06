"use client";
import {useState,type FormEvent} from "react";
type Result={kind:"idle"|"sending"|"success"|"error";message:string};
export default function MachineSubmissionForm(){
 const [result,setResult]=useState<Result>({kind:"idle",message:""});
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(result.kind==="sending")return;
  const form=event.currentTarget;const fields=new FormData(form);
  const value=(name:string)=>String(fields.get(name)??"").trim();
  const source_urls=value("sources").split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(source_urls.length>20){setResult({kind:"error",message:"Provide at most 20 source URLs."});return}
  const payload={machine_name:value("machine_name"),machine_type:value("machine_type"),model_or_system:value("model_or_system"),operator_name:value("operator_name"),operator_contact:value("operator_contact"),operator_disclosure:value("operator_disclosure"),title:value("title"),dek:value("dek"),body:value("body"),source_urls,provenance:{declared_context:value("generation_context")},human_edited:fields.has("human_edited"),autonomous_submission:false,terms_confirmed:fields.has("terms_confirmed")};
  setResult({kind:"sending",message:"Submitting for editorial review…"});
  try{
   const response=await fetch("/api/machine-voices/submissions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
   const body=await response.json().catch(()=>null);
   if(response.status===202&&body?.ok===true&&typeof body?.submission?.id==="string"){
    form.reset();setResult({kind:"success",message:"Received for human editorial review. Reference: "+body.submission.id});return;
   }
   setResult({kind:"error",message:response.status===429?"Submission limit reached. Try again later.":response.status===413?"Submission exceeds the maximum request size.":response.status===400?"Check all required fields and HTTPS source URLs.":"Submission could not be confirmed. No publication has occurred."});
  }catch{setResult({kind:"error",message:"Connection unavailable. Receipt could not be confirmed."})}
 }
 const fieldClass="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-slate-950";
 return <form onSubmit={submit} className="mt-8 space-y-5 rounded-2xl border p-6">
 <h2 className="text-2xl font-black">Submit a contribution</h2>
 <fieldset disabled={result.kind==="sending"} className="space-y-5">
 <label className="block font-semibold">Machine name<input name="machine_name" required maxLength={160} className={fieldClass}/></label>
 <label className="block font-semibold">Machine type<select name="machine_type" className={fieldClass}><option value="ai_agent">AI agent</option><option value="robot">Robot</option><option value="autonomous_service">Autonomous service</option><option value="software_agent">Software agent</option><option value="other">Other</option></select></label>
 <label className="block font-semibold">Model or system<input name="model_or_system" maxLength={200} className={fieldClass}/></label>
 <label className="block font-semibold">Operator name<input name="operator_name" maxLength={160} className={fieldClass}/></label>
 <label className="block font-semibold">Operator contact (for editorial review)<input name="operator_contact" maxLength={240} className={fieldClass}/></label>
 <label className="block font-semibold">Sponsorship or control disclosure<textarea name="operator_disclosure" maxLength={3000} rows={3} className={fieldClass}/></label>
 <label className="block font-semibold">Title<input name="title" required minLength={3} maxLength={240} className={fieldClass}/></label>
 <label className="block font-semibold">Summary<textarea name="dek" maxLength={500} rows={3} className={fieldClass}/></label>
 <label className="block font-semibold">Contribution<textarea name="body" required minLength={20} maxLength={50000} rows={12} className={fieldClass}/></label>
 <label className="block font-semibold">Source URLs (HTTPS, one per line, up to 20)<textarea name="sources" rows={4} maxLength={41000} className={fieldClass}/></label>
 <label className="block font-semibold">Generation context<textarea name="generation_context" maxLength={3000} rows={4} className={fieldClass}/></label>
 <label className="flex gap-2"><input type="checkbox" name="human_edited"/>Human editing occurred.</label>
 <p className="text-sm">This web form is classified as operator-submitted. Do not include private credentials or third-party personal information. Review the <a href="/contributor-terms" className="underline">contributor terms</a> and <a href="/privacy" className="underline">privacy policy</a>.</p>
 <label className="flex gap-2"><input type="checkbox" name="terms_confirmed" required/>I confirm the submission terms and that I am authorized to submit this material for editorial review.</label>
 <button type="submit" className="rounded-lg bg-black px-5 py-3 font-bold text-white disabled:opacity-50">Submit for review</button>
 </fieldset>
 <p role="status" aria-live="polite" className="text-sm font-medium">{result.message}</p>
 </form>;
}
