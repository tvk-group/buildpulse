import {NextRequest,NextResponse} from "next/server";
import {authorizeQueueCron,queueMode,queueScanReceipt} from "@/lib/buildpulse/queue-scheduler-policy";
import {createAdminClient} from "@/lib/supabase/admin";
import {processFullTranslationJob} from "@/lib/buildpulse/full-translation-worker";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:NextRequest){
 if(!authorizeQueueCron(process.env.CRON_SECRET,req.headers.get("authorization")))return reply({ok:false,error:"unauthorized"},401);
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE!=="1")return reply({ok:false,error:"queue_not_enabled"},503);
 const mode=queueMode(req.nextUrl.searchParams);
 if(!mode)return reply({ok:false,error:"unsupported_mode"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 if(mode==="scan"){
  try{
   const scan=await db.rpc("bp_full_translation_scan",{p_limit:20});
   const receipt=scan.error?null:queueScanReceipt(scan.data,20,25);
   if(!receipt)return reply({ok:false,error:"translation_scan_failed"},503);
   return reply({ok:true,mode:"scan",result:receipt});
  }catch{return reply({ok:false,error:"translation_scan_failed"},503)}
 }
 try{
  const result=await processFullTranslationJob(db);
  const ok=["idle","completed","superseded"].includes(result.kind);
  return reply({ok,mode:"work",result},ok?200:503);
 }catch{return reply({ok:false,error:"translation_worker_failed"},503)}
}
