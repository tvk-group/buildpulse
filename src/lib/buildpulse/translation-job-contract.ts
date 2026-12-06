import {articleLocale,articleSegments,type ArticleLocale,type ArticleText} from "./article-translation-policy";
type Obj=Record<string,unknown>;
const object=(v:unknown):v is Obj=>!!v&&typeof v==="object"&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export type ClaimedTranslationJob={kind:"claimed";job_id:string;story_id:string;article_id:string;locale:ArticleLocale;lease_token:string;attempt:number;snapshot:{story:Obj;article:Obj}};
export type TranslationClaim=ClaimedTranslationJob|{kind:"idle"}|{kind:"superseded";job_id:string};
export function parseTranslationClaim(v:unknown):TranslationClaim{
 if(!object(v))throw new Error("invalid_queue_claim");
 if(v.kind==="idle")return {kind:"idle"};
 if(v.kind==="superseded"&&uuid(v.job_id))return {kind:"superseded",job_id:v.job_id};
 const locale=articleLocale(v.locale);
 if(v.kind!=="claimed"||!uuid(v.job_id)||!uuid(v.story_id)||!uuid(v.article_id)||!uuid(v.lease_token)||!locale||locale!==v.locale||typeof v.attempt!=="number"||!Number.isInteger(v.attempt)||v.attempt<1||v.attempt>5||!object(v.snapshot)||!object(v.snapshot.story)||!object(v.snapshot.article)||v.snapshot.story.id!==v.story_id||v.snapshot.article.id!==v.article_id)throw new Error("invalid_queue_claim");
 return {kind:"claimed",job_id:v.job_id,story_id:v.story_id,article_id:v.article_id,locale,lease_token:v.lease_token,attempt:v.attempt,snapshot:{story:v.snapshot.story,article:v.snapshot.article}};
}
function sameInstant(a:unknown,b:unknown){
 if(a===null||a===undefined)return b===null||b===undefined;
 return typeof a==="string"&&typeof b==="string"&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
}
export function snapshotMatchesInput(job:ClaimedTranslationJob,current:{story:Obj;article:ArticleText&{id:string}}){
 const s=job.snapshot.story,a=job.snapshot.article;
 if(current.story.id!==job.story_id||current.article.id!==job.article_id||s.canonical_source_url!==current.story.canonical_source_url||s.verified_by!==current.story.verified_by||s.verification_state!==current.story.verification_state||s.publication_state!==current.story.publication_state||!sameInstant(s.verified_at,current.story.verified_at)||!sameInstant(s.corrected_at,current.story.corrected_at))return false;
 try{return JSON.stringify(articleSegments(a as unknown as ArticleText))===JSON.stringify(articleSegments(current.article))}catch{return false}
}
export function translationFailure(error:unknown):{code:string;retry:boolean}{
 const code=error instanceof Error?error.message:"";
 if(["article_not_published","article_revision_changed","source_snapshot_mismatch","article_incomplete","article_translation_limit","segment_too_large","unsupported_fact_shape"].includes(code))return {code,retry:false};
 if(["translation_invalid_json","translation_segment_count","translation_segment_invalid","article_lookup_failed","database_unavailable","queue_lease_lost"].includes(code))return {code,retry:true};
 return {code:"translation_runtime_failed",retry:true};
}
export function completionKind(v:unknown):"completed"|"superseded"|"lease_lost"{
 if(!object(v)||!["completed","superseded","lease_lost"].includes(String(v.kind)))throw new Error("invalid_queue_completion");
 if(v.kind==="completed"&&(!uuid(v.version_id)||typeof v.reused!=="boolean"))throw new Error("invalid_queue_completion");
 return v.kind as "completed"|"superseded"|"lease_lost";
}
