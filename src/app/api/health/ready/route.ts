import {NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
export const runtime="nodejs";
export const dynamic="force-dynamic";
function reply(ok:boolean){
 return NextResponse.json({status:ok?"ready":"not_ready",scope:"application_database_access"},{status:ok?200:503,headers:{"Cache-Control":"no-store"}});
}
export async function GET(){
 // EnteleDATA is the target, but no unverified API compatibility is assumed.
 // A declared provider other than the implemented transitional backend is not ready.
 const provider=(process.env.BUILDPULSE_BACKEND_PROVIDER??"supabase").trim().toLowerCase();
 if(provider!=="supabase")return reply(false);
 try{
  const db=createAdminClient();if(!db)return reply(false);
  const {error}=await db.from("buildpulse_agents").select("id").limit(1).abortSignal(AbortSignal.timeout(4000));
  return reply(!error);
 }catch{return reply(false)}
}
