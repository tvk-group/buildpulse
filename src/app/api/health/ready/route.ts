import {NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
export const runtime="nodejs";
export const dynamic="force-dynamic";
function reply(ok:boolean){
 return NextResponse.json({status:ok?"ready":"not_ready",scope:"application_and_enabled_feature_table_access"},{status:ok?200:503,headers:{"Cache-Control":"no-store"}});
}
export async function GET(){
 // EnteleDATA remains fail-closed until a real provider contract is implemented.
 const provider=(process.env.BUILDPULSE_BACKEND_PROVIDER??"supabase").trim().toLowerCase();
 if(provider!=="supabase")return reply(false);
 try{
  const db=createAdminClient();if(!db)return reply(false);
  const checks=[{table:"buildpulse_agents",column:"id"}];
  if(process.env.BUILDPULSE_REPORTING_QUEUE==="1")checks.push({table:"buildpulse_reporting_jobs",column:"id"},{table:"buildpulse_reporting_scan",column:"singleton"});
  if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1")checks.push({table:"buildpulse_full_translation_jobs",column:"id"},{table:"buildpulse_full_translation_versions",column:"job_id"},{table:"buildpulse_full_translation_scan",column:"singleton"});
  if(process.env.BUILDPULSE_CORRECTED_ARTICLE_HISTORY==="1")checks.push({table:"buildpulse_story_article_history",column:"id"});
  if(process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS==="1")checks.push({table:"buildpulse_ai_reservations",column:"id"});
  const signal=AbortSignal.timeout(4000);
  const results=await Promise.all(checks.map(({table,column})=>db.from(table).select(column).limit(1).abortSignal(signal)));
  // A readable table is not proof of RPC, provider, or full migration parity.
  return reply(results.every(r=>!r.error));
 }catch{return reply(false)}
}
