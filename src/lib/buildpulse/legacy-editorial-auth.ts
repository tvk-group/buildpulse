import {createHash,timingSafeEqual} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
export const LEGACY_EDITORIAL_LANES=["localization","technology"] as const;
export type LegacyEditorialLane=typeof LEGACY_EDITORIAL_LANES[number];
const settingKeys:Record<LegacyEditorialLane,string>={localization:"localization_scheduler_secret",technology:"technology_scheduler_secret"};
export function sameSecret(expected:unknown,supplied:unknown):boolean{
 if(typeof expected!=="string"||expected.length<16||typeof supplied!=="string"||!supplied.length||supplied.length>4096)return false;
 const a=createHash("sha256").update(expected).digest(),b=createHash("sha256").update(supplied).digest();
 return timingSafeEqual(a,b);
}
export async function authorizeLegacyEditorial(lane:LegacyEditorialLane,req:Request){
 const db=createAdminClient();if(!db)return {ok:false as const,status:503};
 const r=await db.from("buildpulse_private_settings").select("value").eq("key",settingKeys[lane]).maybeSingle();
 if(r.error)return {ok:false as const,status:503};
 if(!sameSecret(r.data?.value,req.headers.get("x-buildpulse-scheduler-secret")))return {ok:false as const,status:401};
 return {ok:true as const,db};
}
