import {NextRequest,NextResponse} from "next/server";
import {timingSafeEqual} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
import {processFullTranslationJob} from "@/lib/buildpulse/full-translation-worker";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
function authorized(req:NextRequest){
 const secret=process.env.CRON_SECRET?.trim();if(!secret)return false;
 const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}
export async function POST(req:NextRequest){
 if(!authorized(req))return reply({ok:false,error:"unauthorized"},401);
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE!=="1")return reply({ok:false,error:"queue_not_enabled"},503);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const mode=req.nextUrl.searchParams.get("mode")??"work";
 if(mode==="scan"){
  const scan=await db.rpc("bp_full_translation_scan",{p_limit:20});
  if(scan.error||!scan.data||typeof scan.data.scanned!=="number"||typeof scan.data.enqueued!=="number")return reply({ok:false,error:"translation_scan_failed"},503);
  return reply({ok:true,mode:"scan",result:scan.data});
 }
 if(mode!=="work")return reply({ok:false,error:"unsupported_mode"},400);
 try{
  const result=await processFullTranslationJob(db);
  const ok=["idle","completed","superseded"].includes(result.kind);
  return reply({ok,mode:"work",result},ok?200:503);
 }catch{return reply({ok:false,error:"translation_worker_failed"},503)}
}
