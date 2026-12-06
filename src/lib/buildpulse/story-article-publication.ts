import {createAdminClient} from "@/lib/supabase/admin";
import {articleRevision} from "@/lib/buildpulse/article-revision";
import {loadReportEvidence} from "@/lib/buildpulse/original-story-reporter";
type Db=NonNullable<ReturnType<typeof createAdminClient>>;
const columns="id,story_id,headline,dek,body_markdown,key_facts,why_it_matters,context,evidence,generation_state,generated_by,reviewed_at,published_at,updated_at";
export async function reviewableOriginalArticle(db:Db,id:string){
 const {data:article,error}=await db.from("buildpulse_story_articles").select(columns).eq("id",id).maybeSingle();
 if(error)throw new Error("article_lookup_failed");
 if(!article||article.generation_state!=="review"||article.generated_by!=="buildpulse-original-report-v2"||article.published_at)throw new Error("article_not_reviewable");
 const source=await loadReportEvidence(db,article.story_id);
 const evidence=Array.isArray(article.evidence)?article.evidence:[];
 const generation=evidence.find((x:any)=>x?.type==="report_generation_v2");
 if(!generation||generation.source_revision!==source.revision||generation.content_rights!=="original_reporting_only")throw new Error("report_source_changed");
 const revision=articleRevision(article,source.story);
 return {article,source,evidence,revision};
}
export async function publishReviewedOriginalArticle(db:Db,id:string,revision:string,reviewer:string,notes:string){
 const current=await reviewableOriginalArticle(db,id);
 if(current.revision!==revision)throw new Error("article_revision_changed");
 if(process.env.BUILDPULSE_ATOMIC_ARTICLE_RELEASE==="1"){
  const enqueue=process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1";
  const r=await db.rpc("bp_release_original_article",{p_article:id,p_actor:reviewer,p_revision:revision,p_source_revision:current.source.revision,p_expected_story:current.source.story,p_expected_article:current.article,p_notes:notes,p_enqueue:enqueue});
  if(r.error||r.data?.kind!=="published"||r.data.id!==id||r.data.revision!==revision||r.data.storyId!==current.article.story_id||typeof r.data.publishedAt!=="string"||!Number.isFinite(Date.parse(r.data.publishedAt))||!Number.isSafeInteger(r.data.enqueued)||r.data.enqueued<0||r.data.enqueued>25)throw new Error("article_release_not_confirmed");
  return {id,storyId:r.data.storyId,publishedAt:r.data.publishedAt,revision,translationEligibility:"published_revision",translationQueue:enqueue?{state:"enqueue_confirmed",enqueued:r.data.enqueued}:{state:"queue_not_enabled"}};
 }
 const {data:audit,error:auditError}=await db.from("buildpulse_workforce_audit_log").insert({
  actor_user_id:reviewer,action:"story_article_release_authorized",resource_type:"story_article",resource_id:id,
  metadata:{article_revision:revision,source_revision:current.source.revision,notes}
 }).select("id").maybeSingle();
 if(auditError||!audit)throw new Error("article_release_audit_failed");
 const latest=await reviewableOriginalArticle(db,id);
 if(latest.revision!==revision||latest.source.revision!==current.source.revision||latest.article.updated_at!==current.article.updated_at)throw new Error("article_revision_changed");
 const now=new Date().toISOString();
 const receipt={type:"editorial_release_v1",article_revision:revision,source_revision:latest.source.revision,verified_at:latest.source.story.verified_at,corrected_at:latest.source.story.corrected_at??null,canonical_source_url:latest.source.story.canonical_source_url,authorized_audit_id:String(audit.id),released_at:now};
 const {data:saved,error}=await db.from("buildpulse_story_articles").update({generation_state:"published",reviewed_at:now,published_at:now,updated_at:now,evidence:[...latest.evidence,receipt]}).eq("id",id).eq("updated_at",latest.article.updated_at).eq("generation_state","review").is("published_at",null).select("id,story_id,published_at").maybeSingle();
 if(error||!saved)throw new Error("article_release_not_confirmed");
 // The authorization record is deliberately written before the conditional publication.
 // A failed conditional update never claims publication, even if authorization remains in the audit ledger.
 let translationQueue:{state:string;enqueued?:number}={state:"queue_not_enabled"};
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1"){
  try{
   const queued=await db.rpc("bp_full_translation_enqueue",{p_story:saved.story_id});
   translationQueue=queued.error||!Number.isInteger(queued.data)||queued.data<0?{state:"scan_recovery_required"}:{state:"enqueue_confirmed",enqueued:queued.data};
  }catch{translationQueue={state:"scan_recovery_required"}}
 }
 return {id:saved.id,storyId:saved.story_id,publishedAt:saved.published_at,revision,translationEligibility:"published_revision",translationQueue};
}
