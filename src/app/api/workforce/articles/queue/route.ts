import {NextResponse} from "next/server";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {createAdminClient} from "@/lib/supabase/admin";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(){
 const auth=await requireBuildPulseWorkforce(["founder","admin","editorial","engineering"]);
 if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_REPORTING_QUEUE!=="1")return reply({ok:true,enabled:false,metrics:null});
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const r=await db.rpc("bp_reporting_metrics");
 if(r.error||!r.data||typeof r.data.states!=="object"||r.data.states===null||!Number.isSafeInteger(r.data.due)||r.data.due<0||!Number.isSafeInteger(r.data.expired_leases)||r.data.expired_leases<0)return reply({ok:false,error:"reporting_metrics_unavailable"},503);
 return reply({ok:true,enabled:true,metrics:r.data});
}
