type Obj=Record<string,unknown>;
const object=(v:unknown):v is Obj=>!!v&&typeof v==="object"&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export type ReportingJob={kind:"claimed";job_id:string;story_id:string;lease_token:string;attempt:number;snapshot:{story:Obj;prior:Obj|null;history_enabled:boolean}};
export type ReportingClaim=ReportingJob|{kind:"idle"}|{kind:"superseded";job_id:string};
export function parseReportingClaim(v:unknown):ReportingClaim{
 if(!object(v))throw Error("report_claim_invalid");
 if(v.kind==="idle")return {kind:"idle"};
 if(v.kind==="superseded"&&uuid(v.job_id))return {kind:"superseded",job_id:v.job_id};
 if(v.kind!=="claimed"||!uuid(v.job_id)||!uuid(v.story_id)||!uuid(v.lease_token)||typeof v.attempt!=="number"||!Number.isInteger(v.attempt)||v.attempt<1||v.attempt>5||!object(v.snapshot)||!object(v.snapshot.story)||v.snapshot.story.id!==v.story_id||typeof v.snapshot.history_enabled!=="boolean"||(v.snapshot.prior!==null&&(!object(v.snapshot.prior)||!uuid(v.snapshot.prior.id))))throw Error("report_claim_invalid");
 return {kind:"claimed",job_id:v.job_id,story_id:v.story_id,lease_token:v.lease_token,attempt:v.attempt,snapshot:{story:v.snapshot.story,prior:v.snapshot.prior as Obj|null,history_enabled:v.snapshot.history_enabled}};
}
function sameInstant(a:unknown,b:unknown){
 if(a===null||a===undefined)return b===null||b===undefined;
 return typeof a==="string"&&typeof b==="string"&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
}
export function reportingSnapshotMatches(job:ReportingJob,story:Obj,prior:Obj|null){
 const s=job.snapshot.story,p=job.snapshot.prior;
 if(["id","title","summary","verification_state","publication_state","verified_by","canonical_source_url"].some(k=>s[k]!==story[k]))return false;
 if(!sameInstant(s.verified_at,story.verified_at)||!sameInstant(s.corrected_at,story.corrected_at))return false;
 if(p===null||prior===null)return p===prior;
 return ["id","generation_state","generated_by"].every(k=>p[k]===prior[k])&&["published_at","reviewed_at","updated_at"].every(k=>sameInstant(p[k],prior[k]));
}
export function reportingFailure(error:unknown):{code:string;disposition:"retry"|"dead"|"skipped"|"superseded"}{
 const code=error instanceof Error?error.message:"";
 if(["report_source_changed","report_snapshot_mismatch","story_not_publishable","source_reverification_required","contradicting_evidence","primary_evidence_missing"].includes(code))return {code,disposition:"superseded"};
 if(code==="insufficient_evidence")return {code,disposition:"skipped"};
 if(["report_invalid_json","invalid_report_shape","invalid_report_text","invalid_report_paragraph","unsupported_evidence_reference","possible_source_copy","report_evidence_lookup_failed","article_lookup_failed","report_lease_lost","reporting_completion_failed"].includes(code))return {code,disposition:"retry"};
 return {code:"reporting_runtime_failed",disposition:"retry"};
}
export function reportingCompletion(v:unknown):{kind:"completed";articleId:string}|{kind:"superseded"|"lease_lost"}{
 if(!object(v))throw Error("reporting_completion_failed");
 if(v.kind==="completed"&&uuid(v.article_id))return {kind:"completed",articleId:v.article_id};
 if(v.kind==="superseded"||v.kind==="lease_lost")return {kind:v.kind};
 throw Error("reporting_completion_failed");
}
