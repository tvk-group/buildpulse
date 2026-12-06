import {NextRequest,NextResponse} from "next/server";
import {authorizeLegacyEditorial,LEGACY_EDITORIAL_LANES,type LegacyEditorialLane} from "@/lib/buildpulse/legacy-editorial-auth";
import {runLegacyEditorialLane} from "@/lib/buildpulse/legacy-editorial-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:NextRequest){
 const lane=req.nextUrl.searchParams.get("lane");
 if(!(LEGACY_EDITORIAL_LANES as readonly string[]).includes(lane??""))return reply({ok:false,error:"invalid_lane"},400);
 if(process.env.BUILDPULSE_LEGACY_EDITORIAL_BRIDGE!=="1")return reply({ok:false,error:"bridge_not_enabled"},503);
 const selected=lane as LegacyEditorialLane;
 try{
  const auth=await authorizeLegacyEditorial(selected,req);
  if(!auth.ok)return reply({ok:false,error:auth.status===401?"unauthorized":"scheduler_auth_unavailable"},auth.status);
  if(selected==="localization"&&process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1")return reply({ok:true,kind:"skipped",reason:"versioned_queue_owns_lane"});
  const result=await runLegacyEditorialLane(auth.db,selected);
  return reply({ok:result.kind!=="failed",...result},result.kind==="failed"?502:200);
 }catch{return reply({ok:false,error:"legacy_editorial_failed"},503)}
}
