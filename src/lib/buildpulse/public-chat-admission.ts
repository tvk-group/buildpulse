import {createHash} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
import {boundedInteger} from "@/lib/buildpulse/ai-budget-policy";
import {configuredPublicChatProviders} from "@/lib/buildpulse/ai-gateway";
export function publicChatRequestsPerMinute(){return boundedInteger(process.env.BUILDPULSE_AI_RPM,12,1,120)}
const globalBucket=createHash("sha256").update("buildpulse-public-chat-global-v1").digest("hex");
export async function publicChatAvailability(){
 const providers=configuredPublicChatProviders();
 if(process.env.BUILDPULSE_PUBLIC_CHAT_ENABLED!=="1"||process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS!=="1"||!providers.length)return {available:false,providers:[]};
 try{
  const db=createAdminClient();if(!db)return {available:false,providers:[]};
  const {data,error}=await db.from("buildpulse_ai_budgets").select("enabled,daily_request_limit,daily_token_limit").eq("task","public_chat").maybeSingle();
  if(error||!data||data.enabled!==true||!Number.isSafeInteger(data.daily_request_limit)||data.daily_request_limit<1||!Number.isSafeInteger(data.daily_token_limit)||data.daily_token_limit<1)return {available:false,providers:[]};
  const schema=await db.from("buildpulse_public_chat_windows").select("minute_start").limit(1).abortSignal(AbortSignal.timeout(3000));
  return schema.error?{available:false,providers:[]}:{available:true,providers};
 }catch{return {available:false,providers:[]}}
}
export async function admitPublicChat():Promise<"allowed"|"limited"|"unavailable">{
 const db=createAdminClient();if(!db)return "unavailable";
 // A shared distributed bucket is deliberately used until the ingress trust
 // boundary is qualified. Never trust arbitrary client-supplied IP headers.
 const r=await db.rpc("bp_public_chat_admit",{p_bucket:globalBucket,p_limit:publicChatRequestsPerMinute()});
 if(r.error||typeof r.data!=="boolean")return "unavailable";
 return r.data?"allowed":"limited";
}
