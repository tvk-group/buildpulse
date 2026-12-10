import {NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {readinessPlan,readinessProbesPassed} from "@/lib/buildpulse/readiness-policy";
export const runtime="nodejs";
export const dynamic="force-dynamic";
function reply(ok:boolean){
 return NextResponse.json({status:ok?"ready":"not_ready",scope:"application_and_enabled_feature_table_access"},{status:ok?200:503,headers:{"Cache-Control":"no-store"}});
}
export async function GET(){
 try{
  const plan=readinessPlan(process.env);
  if(!plan.ok)return reply(false);
  const db=createAdminClient();if(!db)return reply(false);
  const signal=AbortSignal.timeout(4000);
  const results=await Promise.all(plan.checks.map(({table,column})=>db.from(table).select(column).limit(1).abortSignal(signal)));
  return reply(readinessProbesPassed(plan.checks.length,results));
 }catch{return reply(false)}
}
