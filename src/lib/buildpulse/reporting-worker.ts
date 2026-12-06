import {createAdminClient} from "@/lib/supabase/admin";
import {loadReportEvidence,generateOriginalReportDraft,REPORT_ARTICLE_FIELDS} from "@/lib/buildpulse/original-story-reporter";
import {parseReportingClaim,reportingSnapshotMatches,reportingFailure,reportingCompletion} from "@/lib/buildpulse/reporting-job-contract";
import {reportDraftDisposition} from "@/lib/buildpulse/correction-policy";
type Db=NonNullable<ReturnType<typeof createAdminClient>>;
export async function processReportingJob(db:Db){
 const claim=await db.rpc("bp_reporting_claim");
 if(claim.error)throw Error("report_claim_failed");
 const job=parseReportingClaim(claim.data);
 if(job.kind!=="claimed")return {kind:job.kind};
 async function settle(code:string,disposition:"retry"|"dead"|"skipped"|"superseded"){
  const r=await db.rpc("bp_reporting_settle",{p_job:job.job_id,p_token:job.lease_token,p_code:code,p_disposition:disposition});
  if(r.error||r.data!==true)return {kind:"unconfirmed_failure",jobId:job.job_id,code};
  return {kind:disposition==="retry"?(job.attempt>=5?"dead":"retry_recorded"):disposition,jobId:job.job_id,code};
 }
 async function renew(){
  const r=await db.rpc("bp_reporting_renew",{p_job:job.job_id,p_token:job.lease_token});
  if(r.error||r.data!==true)throw Error("report_lease_lost");
 }
 async function current(){
  const source=await loadReportEvidence(db,job.story_id);
  const prior=await db.from("buildpulse_story_articles").select(REPORT_ARTICLE_FIELDS).eq("story_id",job.story_id).maybeSingle();
  if(prior.error)throw Error("article_lookup_failed");
  if(!reportingSnapshotMatches(job,source.story,prior.data))throw Error("report_snapshot_mismatch");
  const historyAllowed=job.snapshot.history_enabled&&process.env.BUILDPULSE_CORRECTED_ARTICLE_HISTORY==="1";
  if(reportDraftDisposition(source.story,prior.data,historyAllowed)==="blocked")throw Error("report_snapshot_mismatch");
  return source;
 }
 try{
  const source=await current();
  await renew();
  const generated=await generateOriginalReportDraft(source);
  if(!generated)return await settle("insufficient_evidence","skipped");
  await renew();
  const latest=await current();
  if(latest.revision!==source.revision)throw Error("report_source_changed");
  const completed=await db.rpc("bp_reporting_complete",{p_job:job.job_id,p_token:job.lease_token,p_draft:generated.row});
  if(completed.error)throw Error("reporting_completion_failed");
  const receipt=reportingCompletion(completed.data);
  return {...receipt,jobId:job.job_id};
 }catch(e){const f=reportingFailure(e);return settle(f.code,f.disposition)}
}
