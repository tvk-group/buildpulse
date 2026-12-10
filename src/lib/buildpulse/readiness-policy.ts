type Env=Record<string,string|undefined>;
type Check={table:string;column:string};
const flags=["BUILDPULSE_PUBLIC_CHAT_ENABLED","BUILDPULSE_AI_ATOMIC_RESERVATIONS","BUILDPULSE_ATOMIC_AGENT_CONTROL","BUILDPULSE_AGENT_SCHEDULER_CUTOVER_CONFIRMED","BUILDPULSE_LEGACY_EDITORIAL_BRIDGE","BUILDPULSE_REPORTING_QUEUE","BUILDPULSE_VERSIONED_TRANSLATION_QUEUE","BUILDPULSE_CORRECTED_ARTICLE_HISTORY","BUILDPULSE_ATOMIC_ARTICLE_RELEASE","BUILDPULSE_AUTO_PUBLISH_TRANSLATIONS"] as const;
export function readinessPlan(env:Env):{ok:boolean;checks:Check[];errors:string[]}{
 const errors:string[]=[],checks=new Map<string,Check>();
 const enabled=(flag:typeof flags[number])=>env[flag]==="1";
 for(const key of ["BUILDPULSE_BACKEND_PROVIDER","NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER"]){
  if((env[key]??"supabase").trim().toLowerCase()!=="supabase")errors.push("unqualified_backend:"+key);
 }
 for(const flag of flags)if(env[flag]!==undefined&&env[flag]!=="0"&&env[flag]!=="1")errors.push("invalid_flag:"+flag);
 for(const [feature,required] of [["BUILDPULSE_PUBLIC_CHAT_ENABLED","BUILDPULSE_AI_ATOMIC_RESERVATIONS"],["BUILDPULSE_AGENT_SCHEDULER_CUTOVER_CONFIRMED","BUILDPULSE_ATOMIC_AGENT_CONTROL"],["BUILDPULSE_AUTO_PUBLISH_TRANSLATIONS","BUILDPULSE_VERSIONED_TRANSLATION_QUEUE"]] as const){
  if(enabled(feature)&&!enabled(required))errors.push("missing_dependency:"+required);
 }
 const add=(table:string,column:string)=>checks.set(table+"."+column,{table,column});
 add("buildpulse_agents","id");
 if(enabled("BUILDPULSE_ATOMIC_AGENT_CONTROL")){add("buildpulse_agent_runs","id");add("buildpulse_agent_approvals","id");add("buildpulse_workforce_audit_log","id")}
 if(enabled("BUILDPULSE_PUBLIC_CHAT_ENABLED"))add("buildpulse_public_chat_windows","minute_start");
 if(enabled("BUILDPULSE_LEGACY_EDITORIAL_BRIDGE")){add("buildpulse_legacy_editorial_leases","lane");add("buildpulse_job_runs","id")}
 if(enabled("BUILDPULSE_REPORTING_QUEUE")){add("buildpulse_reporting_jobs","id");add("buildpulse_reporting_scan","singleton")}
 if(enabled("BUILDPULSE_VERSIONED_TRANSLATION_QUEUE")){add("buildpulse_full_translation_jobs","id");add("buildpulse_full_translation_versions","job_id");add("buildpulse_full_translation_scan","singleton")}
 if(enabled("BUILDPULSE_CORRECTED_ARTICLE_HISTORY"))add("buildpulse_story_article_history","id");
 if(enabled("BUILDPULSE_AI_ATOMIC_RESERVATIONS")){add("buildpulse_ai_reservations","id");add("buildpulse_ai_budgets","task");add("buildpulse_ai_usage_events","id")}
 if(enabled("BUILDPULSE_ATOMIC_ARTICLE_RELEASE")){add("buildpulse_story_articles","id");add("buildpulse_stories","id");add("buildpulse_story_evidence","id");add("buildpulse_workforce_profiles","user_id");add("role_assignments","user_id");add("buildpulse_workforce_audit_log","id")}
 return {ok:errors.length===0,checks:[...checks.values()],errors};
}
// A successful read probe is not a proof of RPC, RLS, provider or migration parity.
export function readinessProbesPassed(expected:number,results:unknown):boolean{
 return Number.isSafeInteger(expected)&&expected>0&&Array.isArray(results)&&results.length===expected&&results.every(row=>row!==null&&typeof row==="object"&&!Array.isArray(row)&&"error" in row&&row.error===null);
}
