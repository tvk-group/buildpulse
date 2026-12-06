import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {draftStoryLocalization} from "@/lib/buildpulse/localize-story";
import {startBuildPulseJob} from "@/lib/buildpulse/job-run";
const supported=new Set(["en","de","fr","tr","es","it","pt","ru","pl","nl","sv","no","fi","da","ro","hu","cs","el","bg","uk","zh","ja","ko","ar","hi"]);
const maxAttempts=20;
function authorized(req:NextRequest){const s=process.env.CRON_SECRET?.trim();return Boolean(s&&req.headers.get("authorization")===`Bearer ${s}`)}
function reply(body:unknown,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}})}
export async function GET(req:NextRequest){
 if(!authorized(req))return reply({ok:false,error:"unauthorized"},401);
 const locales=[...new Set((process.env.BUILDPULSE_LOCALIZE_LOCALES||[...supported].join(",")).split(",").map(x=>x.trim().toLowerCase()).filter(x=>supported.has(x)))];
 if(!locales.length)return reply({ok:false,error:"no_locales_configured"},503);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"unavailable"},503);
 const runId=await startBuildPulseJob("localize");if(!runId)return reply({ok:false,error:"job_ledger_unavailable"},503);
 let attempted=0,created=0,skipped=0,failed=0;
 const errorCounts:Record<string,number>={};
 const recordFailure=(key:string)=>{failed++;errorCounts[key]=(errorCounts[key]??0)+1};
 let fatal:string|null=null;
 try{
  const {data:stories,error}=await db.from("buildpulse_stories").select("id,source_id,published_at,buildpulse_sources(country_code,source_language,geographic_scope)").eq("verification_state","verified").not("verified_at","is",null).not("verified_by","is",null).not("canonical_source_url","is",null).order("published_at",{ascending:false}).limit(12);
  if(error)throw new Error("story_lookup_failed");
  outer:for(const s of stories??[]){
   const source=(s as any).buildpulse_sources;if(!source?.source_language)continue;
   for(const locale of locales){
    if(locale===String(source.source_language).toLowerCase().split("-")[0]){skipped++;continue}
    if(attempted>=maxAttempts)break outer;
    const ex=await db.from("buildpulse_story_localizations").select("id").eq("story_id",s.id).eq("locale",locale).maybeSingle();
    if(ex.error)throw new Error("localization_lookup_failed");
    if(ex.data){skipped++;continue}
    attempted++;
    try{
     const out=await draftStoryLocalization(s.id,locale);
     if("skipped" in out&&out.skipped){skipped++;continue}
     if(out.id)created++;else recordFailure("creation_unconfirmed");
    }catch(e){
     const code=e instanceof Error?e.message:"";
     recordFailure(["localization_invalid_json","localization_invalid_shape","story_not_verified","localization_write_failed","localization_conflict_unconfirmed","localization_lookup_failed"].includes(code)?code:"translation_provider_or_runtime_failed");
    }
   }
  }
 }catch(e){fatal=e instanceof Error&&["story_lookup_failed","localization_lookup_failed"].includes(e.message)?e.message:"localization_scheduler_failed"}
 const metrics={locales,attempted,created,skipped,failed,errorCounts};
 const unsuccessful=Boolean(fatal||failed);
 const {data:saved,error:saveError}=await db.from("buildpulse_job_runs").update({status:unsuccessful?"failed":"ok",metrics,finished_at:new Date().toISOString(),error:fatal??(failed?"one or more localization drafts failed":null)}).eq("id",runId).eq("status","running").select("id").maybeSingle();
 if(saveError||!saved)return reply({ok:false,error:"job_finalization_failed",...metrics},500);
 return reply({ok:!unsuccessful,error:fatal??(failed?"localization_drafts_failed":null),...metrics},unsuccessful?502:200);
}
