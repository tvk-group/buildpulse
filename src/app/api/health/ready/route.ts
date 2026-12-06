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
  if(process.env.BUILDPULSE_PUBLIC_CHAT_ENABLED==="1"&&process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS!=="1")return reply(false);
  if(process.env.BUILDPULSE_AGENT_SCHEDULER_CUTOVER_CONFIRMED==="1"&&process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL!=="1")return reply(false);
  const checks=[{table:"buildpulse_agents",column:"id"}];
  if(process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL==="1")checks.push({table:"buildpulse_agent_runs",column:"id"},{table:"buildpulse_agent_approvals",column:"id"},{table:"buildpulse_workforce_audit_log",column:"id"});
  if(process.env.BUILDPULSE_PUBLIC_CHAT_ENABLED==="1")checks.push({table:"buildpulse_public_chat_windows",column:"minute_start"},{table:"buildpulse_ai_budgets",column:"task"});
  if(process.env.BUILDPULSE_LEGACY_EDITORIAL_BRIDGE==="1")checks.push({table:"buildpulse_legacy_editorial_leases",column:"lane"});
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
