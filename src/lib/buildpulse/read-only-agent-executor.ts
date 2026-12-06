import {createAdminClient} from "@/lib/supabase/admin";
import {exactMetricCounts,confirmedCount,summarizeReadOnlyEvidence,type ReadOnlyAgentAction,type EvidenceCounts} from "@/lib/buildpulse/read-only-agent-policy";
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
  case "summarize":{
   const [posts,recent,publicPosts]=await Promise.all([
    db.from("buildpulse_social_posts").select("id",{head:true,count:"exact"}),
    db.from("buildpulse_social_posts").select("id",{head:true,count:"exact"}).gte("created_at",since),
    db.from("buildpulse_social_posts").select("id",{head:true,count:"exact"}).eq("visibility","public").eq("status","published")
   ]);
   counts={recorded_posts:confirmedCount(posts),posts_created_last_24h:confirmedCount(recent),public_published_post_rows:confirmedCount(publicPosts)};break;
  }
  case "detect_duplicate":{
   const result=await db.rpc("bp_agent_duplicate_metrics");
   if(result.error)throw new Error("Duplicate metrics unavailable");
   counts=exactMetricCounts(result.data,["hashed_story_rows","duplicate_hash_groups","rows_in_duplicate_hash_groups","excess_rows_in_duplicate_hash_groups"]);break;
  }
  case "inspect_media_metadata":{
   const [all,unknown,blocked]=await Promise.all([
    db.from("buildpulse_story_articles").select("id",{head:true,count:"exact"}),
    db.from("buildpulse_story_articles").select("id",{head:true,count:"exact"}).eq("hero_image_rights_status","unknown"),
    db.from("buildpulse_story_articles").select("id",{head:true,count:"exact"}).eq("hero_image_rights_status","blocked")
   ]);
   counts={article_rows:confirmedCount(all),unknown_media_rights_rows:confirmedCount(unknown),blocked_media_rights_rows:confirmedCount(blocked)};break;
  }
  default:throw new Error("Unsupported read-only agent action");
 }
 return {action,counts,summary:summarizeReadOnlyEvidence(action,counts),observedAt:now.toISOString(),scope:"database_observation_only" as const};
}
