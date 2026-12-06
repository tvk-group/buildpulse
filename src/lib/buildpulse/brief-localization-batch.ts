import {createAdminClient} from "@/lib/supabase/admin";
import {ARTICLE_LOCALES} from "@/lib/buildpulse/article-translation-policy";
import {draftStoryLocalization} from "@/lib/buildpulse/localize-story";
import {sourceVerifiedAfterCorrection} from "@/lib/buildpulse/correction-policy";
type Db=NonNullable<ReturnType<typeof createAdminClient>>;
export async function runBriefLocalizationBatch(db:Db,beforeWork:()=>Promise<void>=async()=>{},maxAttempts=4){
 const supported=new Set<string>(ARTICLE_LOCALES);
 const locales=[...new Set((process.env.BUILDPULSE_LOCALIZE_LOCALES||ARTICLE_LOCALES.join(",")).split(",").map(x=>x.trim().toLowerCase()).filter(x=>supported.has(x)))];
 if(!locales.length)throw new Error("no_locales_configured");
 const {data:stories,error}=await db.from("buildpulse_stories").select("id,verification_state,publication_state,verified_at,corrected_at,buildpulse_sources(source_language)").eq("verification_state","verified").in("publication_state",["active","corrected"]).not("verified_at","is",null).not("verified_by","is",null).not("canonical_source_url","is",null).order("published_at",{ascending:false}).order("id").limit(12);
 if(error)throw new Error("story_lookup_failed");
 let attempted=0,created=0,skipped=0,failed=0;
 const errorCounts:Record<string,number>={};
 const known=["localization_invalid_json","localization_invalid_shape","story_not_verified","localization_write_failed","localization_conflict_unconfirmed","localization_lookup_failed","localization_source_changed"];
 outer:for(const s of stories??[]){
  if(!sourceVerifiedAfterCorrection(s))continue;
  const source=(s as any).buildpulse_sources;
  if(!source?.source_language)continue;
  for(const locale of locales){
   if(locale===String(source.source_language).toLowerCase().split("-")[0]){skipped++;continue}
   if(attempted>=Math.max(1,Math.min(20,maxAttempts)))break outer;
   const existing=await db.from("buildpulse_story_localizations").select("id").eq("story_id",s.id).eq("locale",locale).maybeSingle();
   if(existing.error)throw new Error("localization_lookup_failed");
   if(existing.data){skipped++;continue}
   await beforeWork();attempted++;
   try{
    const out=await draftStoryLocalization(s.id,locale,beforeWork);
    if("skipped" in out&&out.skipped)skipped++;
    else if(out.id)created++;
    else throw new Error("localization_conflict_unconfirmed");
   }catch(e){
    if(e instanceof Error&&e.message==="legacy_editorial_lease_lost")throw e;
    const raw=e instanceof Error?e.message:"";
    const code=known.includes(raw)?raw:"translation_provider_or_runtime_failed";
    failed++;errorCounts[code]=(errorCounts[code]??0)+1;
   }
  }
 }
 return {locales,attempted,created,skipped,failed,errorCounts};
}
