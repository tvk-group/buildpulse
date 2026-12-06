import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {runBriefLocalizationBatch} from "@/lib/buildpulse/brief-localization-batch";
import {sameSecret} from "@/lib/buildpulse/legacy-editorial-auth";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:NextRequest){
 if(!process.env.CRON_SECRET||!sameSecret("Bearer "+process.env.CRON_SECRET.trim(),req.headers.get("authorization")))return reply({ok:false,error:"unauthorized"},401);
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1"||process.env.BUILDPULSE_LEGACY_EDITORIAL_BRIDGE==="1")return reply({ok:true,kind:"skipped",reason:"other_scheduler_owns_lane"});
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const start=await db.from("buildpulse_job_runs").insert({job_name:"localize",status:"running"}).select("id").single();
 if(start.error||!start.data?.id)return reply({ok:false,error:"job_ledger_unavailable"},503);
 let metrics:Record<string,unknown>={};let failure:string|null=null;
 try{const result=await runBriefLocalizationBatch(db,async()=>{},4);metrics=result;if(result.failed)failure="localization_drafts_failed"}catch{failure="localization_scheduler_failed"}
 const saved=await db.from("buildpulse_job_runs").update({status:failure?"failed":"ok",metrics,error:failure,finished_at:new Date().toISOString()}).eq("id",start.data.id).eq("status","running").select("id").maybeSingle();
 if(saved.error||!saved.data)return reply({ok:false,error:"job_finalization_failed"},503);
 return reply({ok:!failure,error:failure,...metrics},failure?502:200);
}
