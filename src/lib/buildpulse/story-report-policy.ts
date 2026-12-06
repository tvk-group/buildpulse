export type ReportEvidence={id:string;url:string;text:string;kind:"primary"|"supporting"};
type EvidenceRow={id?:unknown;source_url?:unknown;source_kind?:unknown;notes?:unknown};
type Story={id:string;title:unknown;summary:unknown;verification_state:unknown;verified_at:unknown;verified_by:unknown;canonical_source_url:unknown;publication_state:unknown;corrected_at?:unknown};
function https(value:unknown):string|null{
 if(typeof value!=="string")return null;
 try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password?u.toString():null}catch{return null}
}
function words(text:string){return text.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu)??[]}
function copiedPassage(input:string,output:string){
 const from=words(input),to=words(output),width=12;
 if(from.length<width||to.length<width)return false;
 const phrases=new Set<string>();
 for(let i=0;i<=from.length-width;i++)phrases.add(from.slice(i,i+width).join(" "));
 for(let i=0;i<=to.length-width;i++)if(phrases.has(to.slice(i,i+width).join(" ")))return true;
 return false;
}
export function reportingEvidence(story:Story,rows:EvidenceRow[]):ReportEvidence[]{
 const url=https(story.canonical_source_url);
 if(story.verification_state!=="verified"||!story.verified_at||!story.verified_by||!url||!["active","corrected"].includes(String(story.publication_state)))throw new Error("story_not_publishable");
 if(rows.some(r=>r.source_kind==="contradicting"))throw new Error("contradicting_evidence");
 if(!rows.some(r=>r.source_kind==="primary"&&https(r.source_url)===url))throw new Error("primary_evidence_missing");
 const title=typeof story.title==="string"?story.title.trim():"";
 const summary=typeof story.summary==="string"?story.summary.trim():"";
 if(!title||summary.length<300||summary.length>8000)throw new Error("insufficient_evidence");
 const output:ReportEvidence[]=[{id:"primary",url,text:title+"\n"+summary,kind:"primary"}];
 // Notes may only be included after a separately qualified evidence adapter supplies
 // factual material; generic verification notes and source URLs alone are not facts.
 return output;
}
type CitedParagraph={text:string;evidence_ids:string[]};
function checkedText(value:unknown,max:number,min=1){
 if(typeof value!=="string"||value.trim().length<min||value.trim().length>max)throw new Error("invalid_report_text");
 return value.trim();
}
export function validateReportDraft(value:unknown,evidence:ReportEvidence[]){
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid_report_shape");
 const r=value as Record<string,unknown>;
 if(r.status==="insufficient_evidence")return null;
 if(r.status!=="draft"||!Array.isArray(r.paragraphs)||r.paragraphs.length<2||r.paragraphs.length>12)throw new Error("invalid_report_shape");
 const ids=new Set(evidence.map(x=>x.id));
 function paragraph(v:unknown):CitedParagraph{
  if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("invalid_report_paragraph");
  const p=v as Record<string,unknown>,text=checkedText(p.text,2500,20);
  if(!Array.isArray(p.evidence_ids)||!p.evidence_ids.length||p.evidence_ids.some(x=>typeof x!=="string"||!ids.has(x)))throw new Error("unsupported_evidence_reference");
  if(evidence.some(e=>copiedPassage(e.text,text)))throw new Error("possible_source_copy");
  return {text,evidence_ids:[...new Set(p.evidence_ids as string[])]};
 }
 const paragraphs=r.paragraphs.map(paragraph);
 const headline=checkedText(r.headline,240,3),dek=checkedText(r.dek,800,20);
 if(evidence.some(e=>copiedPassage(e.text,headline)||copiedPassage(e.text,dek)))throw new Error("possible_source_copy");
 const facts=Array.isArray(r.key_facts)?r.key_facts.map(paragraph):[];
 if(facts.length>12)throw new Error("invalid_report_shape");
 const body=paragraphs.map(p=>p.text).join("\n\n");
 return {headline,dek,body_markdown:body,key_facts:facts.map(p=>({text:p.text,evidence_ids:p.evidence_ids})),claims:paragraphs.map((p,i)=>({paragraph:i,evidence_ids:p.evidence_ids})),why_it_matters:null,context:null};
}
