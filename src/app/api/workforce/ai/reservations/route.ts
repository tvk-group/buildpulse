import {NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(){
 const auth=await requireBuildPulseWorkforce(["founder","admin","finance","engineering"]);
 if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS!=="1")return reply({ok:true,enabled:false,metrics:null});
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 try{
  const r=await db.rpc("bp_ai_reservation_metrics");
  if(r.error||!r.data||!Array.isArray(r.data.tasks)||typeof r.data.observed_at!=="string")return reply({ok:false,error:"reservation_metrics_unavailable"},503);
  return reply({ok:true,enabled:true,scope:"participating_gateway_reservations_only",metrics:r.data});
 }catch{return reply({ok:false,error:"reservation_metrics_unavailable"},503)}
}
