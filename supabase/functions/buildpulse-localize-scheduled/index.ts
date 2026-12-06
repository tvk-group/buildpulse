import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({ok:false,error:"method_not_allowed"},405);
 const supplied=req.headers.get("x-buildpulse-scheduler-secret");
 if(!supplied||supplied.length>4096)return json({ok:false,error:"unauthorized"},401);
 const dbUrl=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!dbUrl||!key)return json({ok:false,error:"scheduler_auth_unavailable"},503);
 try{
  const db=createClient(dbUrl,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const r=await db.from("buildpulse_private_settings").select("value").eq("key","localization_scheduler_secret").maybeSingle();
  if(r.error)return json({ok:false,error:"scheduler_auth_unavailable"},503);
  if(typeof r.data?.value!=="string"||r.data.value.length<16)return json({ok:false,error:"scheduler_auth_unavailable"},503);
  const digest=async(value:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));
  const [a,b]=await Promise.all([digest(r.data.value),digest(supplied)]);let diff=0;
  for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  if(diff!==0)return json({ok:false,error:"unauthorized"},401);
  const configured=Deno.env.get("BUILDPULSE_LEGACY_EDITORIAL_BRIDGE_URL");
  if(!configured)return json({ok:false,error:"bridge_not_configured"},503);
  const origin=new URL(configured);
  if(origin.protocol!=="https:"||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=="/")return json({ok:false,error:"invalid_bridge_origin"},503);
  const endpoint=new URL("/api/cron/legacy-editorial",origin);endpoint.searchParams.set("lane","localization");
  const response=await fetch(endpoint,{method:"POST",headers:{"x-buildpulse-scheduler-secret":supplied},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(120000)});
  await response.body?.cancel().catch(()=>{});
  return response.ok?json({ok:true,delegated:true}):json({ok:false,error:"editorial_bridge_failed",upstreamStatus:response.status},502);
 }catch{return json({ok:false,error:"editorial_bridge_unavailable"},503)}
});
