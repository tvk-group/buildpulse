import {NextRequest,NextResponse} from "next/server";
import {timingSafeEqual} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
import {processReportingJob} from "@/lib/buildpulse/reporting-worker";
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
 if(process.env.BUILDPULSE_REPORTING_QUEUE!=="1")return reply({ok:false,error:"queue_not_enabled"},503);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const mode=req.nextUrl.searchParams.get("mode")??"work";
 if(mode==="scan"){
  const scan=await db.rpc("bp_reporting_scan",{p_limit:30,p_history:process.env.BUILDPULSE_CORRECTED_ARTICLE_HISTORY==="1"});
  if(scan.error||!scan.data||!Number.isSafeInteger(scan.data.scanned)||!Number.isSafeInteger(scan.data.enqueued)||scan.data.scanned<0||scan.data.enqueued<0)return reply({ok:false,error:"reporting_scan_failed"},503);
  return reply({ok:true,mode:"scan",result:scan.data});
 }
 if(mode!=="work")return reply({ok:false,error:"unsupported_mode"},400);
 try{const result=await processReportingJob(db);const ok=["idle","completed","superseded","skipped"].includes(result.kind);return reply({ok,mode:"work",result},ok?200:503)}
 catch{return reply({ok:false,error:"reporting_worker_failed"},503)}
}
