import {createAdminClient} from "@/lib/supabase/admin";
import {publishedArticleInput,generateFullArticleTranslation} from "@/lib/buildpulse/full-article-localization";
import {automaticTranslationReleaseAllowed} from "@/lib/buildpulse/translation-release-policy";
import {parseTranslationClaim,snapshotMatchesInput,translationFailure,completionKind} from "@/lib/buildpulse/translation-job-contract";
type Db=NonNullable<ReturnType<typeof createAdminClient>>;
export async function processFullTranslationJob(db:Db){
 const claim=await db.rpc("bp_full_translation_claim");
 if(claim.error)throw new Error("translation_claim_failed");
 const job=parseTranslationClaim(claim.data);
 if(job.kind!=="claimed")return {kind:job.kind};
 const renew=async()=>{
  const lease=await db.rpc("bp_full_translation_renew",{p_job:job.job_id,p_token:job.lease_token});
  if(lease.error||lease.data!==true)throw new Error("queue_lease_lost");
 };
 try{
  const original=await publishedArticleInput(db,job.story_id);
  if(!snapshotMatchesInput(job,original))throw new Error("source_snapshot_mismatch");
  const autoEnabled=process.env.BUILDPULSE_AUTO_PUBLISH_TRANSLATIONS==="1";
  const {full,providers,models,reviewModels,allBatchesPassed,numbersPreserved}=await generateFullArticleTranslation(original,job.locale,autoEnabled,renew);
  await renew();
  const latest=await publishedArticleInput(db,job.story_id);
  if(latest.revision!==original.revision||!snapshotMatchesInput(job,latest))throw new Error("article_revision_changed");
  const autoRelease=automaticTranslationReleaseAllowed({enabled:autoEnabled,allBatchesPassed,literalNumbersPreserved:numbersPreserved,revisionUnchanged:true,priorDecision:false});
  const payload={title:full.title,summary:full.summary,body_text:full.body_text,provider:providers.join(","),model:models.join(","),provenance:{coverage:"full_article_v1",article_revision:original.revision,article_id:original.article.id,canonical_source_url:original.story.canonical_source_url,verified_at:original.story.verified_at,corrected_at:original.story.corrected_at??null,generated_at:new Date().toISOString(),segment_count:full.segment_count,key_facts:full.key_facts,why_it_matters:full.why_it_matters,context:full.context,release_mode:autoRelease?"automated_machine_translation":"human_review_required",automatic_review_models:reviewModels,automatic_review_passed:allBatchesPassed}};
  const result=await db.rpc("bp_full_translation_complete",{p_job:job.job_id,p_token:job.lease_token,p_revision:original.revision,p_payload:payload,p_auto_approved:autoRelease});
  if(result.error)throw new Error("queue_completion_failed");
  const kind=completionKind(result.data);
  return {kind,jobId:job.job_id,locale:job.locale};
 }catch(error){
  const failure=translationFailure(error);
  const result=await db.rpc("bp_full_translation_fail",{p_job:job.job_id,p_token:job.lease_token,p_code:failure.code,p_retry:failure.retry});
  if(result.error||result.data!==true)return {kind:"unconfirmed_failure",jobId:job.job_id,code:failure.code};
  return {kind:"failed",jobId:job.job_id,code:failure.code,retryRequested:failure.retry};
 }
}
