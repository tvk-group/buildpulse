import {createAdminClient} from "@/lib/supabase/admin";
import type {LegacyEditorialLane} from "@/lib/buildpulse/legacy-editorial-auth";
import {runBriefLocalizationBatch} from "@/lib/buildpulse/brief-localization-batch";
import {runTechnologyEditorialAgent} from "@/lib/buildpulse/technology-agent";
type Db=NonNullable<ReturnType<typeof createAdminClient>>;
const jobNames:Record<LegacyEditorialLane,string>={localization:"localize-supabase",technology:"technology-editorial-supabase"};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function runLegacyEditorialLane(db:Db,lane:LegacyEditorialLane){
 const claim=await db.rpc("bp_claim_legacy_editorial",{p_lane:lane});
 if(claim.error)throw new Error("legacy_editorial_claim_failed");
 if(claim.data===null)return {kind:"busy",lane};
 if(typeof claim.data!=="string"||!uuid.test(claim.data))throw new Error("legacy_editorial_claim_invalid");
 const token=claim.data;
 let runId:string|null=null;
 let result:Record<string,unknown>={};
 let failed=false;
 const renew=async()=>{
  const r=await db.rpc("bp_renew_legacy_editorial",{p_lane:lane,p_token:token});
  if(r.error||r.data!==true)throw new Error("legacy_editorial_lease_lost");
 };
 try{
  const start=await db.from("buildpulse_job_runs").insert({job_name:jobNames[lane],status:"running",started_at:new Date().toISOString()}).select("id").single();
  if(start.error||typeof start.data?.id!=="string")throw new Error("job_ledger_unavailable");
  runId=start.data.id;
  await renew();
  result=lane==="localization"?await runBriefLocalizationBatch(db,renew,1):await runTechnologyEditorialAgent(renew);
  failed=lane==="localization"&&typeof result.failed==="number"&&result.failed>0;
  await renew();
  const end=await db.from("buildpulse_job_runs").update({status:failed?"failed":"ok",metrics:result,error:failed?"localization_draft_failed":null,finished_at:new Date().toISOString()}).eq("id",runId).eq("status","running").select("id").maybeSingle();
  if(end.error||!end.data)throw new Error("job_finalization_failed");
  return {kind:failed?"failed":"completed",lane,result};
 }catch(error){
  if(runId){
   // A former lease holder must not write a successful result after ownership changes.
   const failure=await db.from("buildpulse_job_runs").update({status:"failed",error:"legacy_editorial_run_failed",finished_at:new Date().toISOString()}).eq("id",runId).eq("status","running").select("id").maybeSingle();
   if(failure.error)throw new Error("job_finalization_failed");
  }
  throw error;
 }finally{
  try{const release=await db.rpc("bp_release_legacy_editorial",{p_lane:lane,p_token:token});if(release.error||release.data!==true)console.warn("legacy_editorial_release_unconfirmed",{lane})}catch{console.warn("legacy_editorial_release_unconfirmed",{lane})}
 }
}
