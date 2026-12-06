import {createAdminClient} from "@/lib/supabase/admin";
import {confirmedCount,summarizeReadOnlyEvidence,type ReadOnlyAgentAction,type EvidenceCounts} from "@/lib/buildpulse/read-only-agent-policy";
type Admin=NonNullable<ReturnType<typeof createAdminClient>>;
export async function executeReadOnlyAgentAction(db:Admin,action:ReadOnlyAgentAction,now=new Date()){
 const since=new Date(now.getTime()-24*60*60*1000).toISOString();
 let counts:EvidenceCounts;
 switch(action){
  case "health_check":{
   const [all,failed,running]=await Promise.all([
    db.from("buildpulse_job_runs").select("id",{head:true,count:"exact"}).gte("started_at",since),
    db.from("buildpulse_job_runs").select("id",{head:true,count:"exact"}).gte("started_at",since).eq("status","failed"),
    db.from("buildpulse_job_runs").select("id",{head:true,count:"exact"}).eq("status","running")
   ]);
   counts={job_runs_last_24h:confirmedCount(all),failed_job_runs_last_24h:confirmedCount(failed),recorded_running_jobs:confirmedCount(running)};break;
  }
  case "check_routes":{
   const [all,never,old]=await Promise.all([
    db.from("buildpulse_route_inventory").select("id",{head:true,count:"exact"}).eq("enabled",true),
    db.from("buildpulse_route_inventory").select("id",{head:true,count:"exact"}).eq("enabled",true).is("last_audited_at",null),
    db.from("buildpulse_route_inventory").select("id",{head:true,count:"exact"}).eq("enabled",true).lt("last_audited_at",since)
   ]);
   counts={enabled_inventory_routes:confirmedCount(all),never_audited:confirmedCount(never),last_audit_older_than_24h:confirmedCount(old)};break;
  }
  case "inspect_source_health":{
   const [all,never,old]=await Promise.all([
    db.from("buildpulse_sources").select("id",{head:true,count:"exact"}).eq("enabled",true),
    db.from("buildpulse_sources").select("id",{head:true,count:"exact"}).eq("enabled",true).is("last_fetched_at",null),
    db.from("buildpulse_sources").select("id",{head:true,count:"exact"}).eq("enabled",true).lt("last_fetched_at",since)
   ]);
   counts={enabled_sources:confirmedCount(all),never_fetched:confirmedCount(never),last_fetch_older_than_24h:confirmedCount(old)};break;
  }
  default:throw new Error("Unsupported read-only agent action");
 }
 return {action,counts,summary:summarizeReadOnlyEvidence(action,counts),observedAt:now.toISOString(),scope:"database_observation_only" as const};
}
