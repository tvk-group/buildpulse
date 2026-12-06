import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {articleLocale} from "@/lib/buildpulse/article-translation-policy";
import {hydrateNewsCards,PUBLIC_STORY_FIELDS,type NewsStoryRow} from "@/lib/buildpulse/news-card-runtime";
import {internalStoryHref} from "@/lib/buildpulse/news-card-policy";

export const dynamic="force-dynamic";
const clean=(v:string|null,n:number)=>String(v??"").trim().slice(0,n);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fields="id,name,country_code,region_name,city_name,source_language,geographic_scope";
export async function GET(req:NextRequest){
 const db=createAdminClient();if(!db)return reply({ok:false,error:"unavailable"},503);
 const u=new URL(req.url),country=clean(u.searchParams.get("country"),2).toUpperCase(),region=clean(u.searchParams.get("region"),80),city=clean(u.searchParams.get("city"),80);
 const requested=u.searchParams.get("locale")??"en",locale=articleLocale(requested);
 if(!locale||country&&!/^[A-Z]{2}$/.test(country)||/[%_\\]/.test(region+city))return reply({ok:false,error:"invalid_request"},400);
 let coverage="requested";
 let sq=db.from("buildpulse_sources").select(fields).eq("enabled",true);
 if(country)sq=sq.eq("country_code",country);if(region)sq=sq.ilike("region_name",region);if(city)sq=sq.ilike("city_name",city);
 let {data:sources,error:se}=await sq.order("id").limit(100);
 if(se)return reply({ok:false,error:"source_query_failed"},503);
 if(!(sources??[]).length&&city&&country){
  const r=await db.from("buildpulse_sources").select(fields).eq("enabled",true).eq("country_code",country).order("id").limit(100);
  if(r.error)return reply({ok:false,error:"source_query_failed"},503);
  sources=r.data??[];coverage="country_fallback";
 }
 const ids=(sources??[]).map(s=>s.id);
 if(!ids.length)return reply({ok:true,locale,country,region,city,coverage,stories:[]});
 const {data:stories,error}=await db.from("buildpulse_stories").select(PUBLIC_STORY_FIELDS).in("source_id",ids).eq("verification_state","verified").in("publication_state",["active","corrected"]).not("verified_at","is",null).not("verified_by","is",null).not("canonical_source_url","is",null).order("published_at",{ascending:false,nullsFirst:false}).order("id",{ascending:true}).limit(80);
 if(error)return reply({ok:false,error:"story_query_failed"},503);
 try{
  const cards=await hydrateNewsCards(db,(stories??[]) as unknown as NewsStoryRow[],locale),sm=new Map((sources??[]).map(s=>[s.id,s]));
  return reply({ok:true,locale,country,region,city,coverage,stories:cards.map(s=>{
   const src=sm.get(s.source_id);
   return {id:s.id,title:s.title,summary:s.summary,category:s.category,url:internalStoryHref(s.id,locale),canonicalSourceUrl:s.canonical_source_url,publishedAt:s.published_at,translated:s.localized,fullArticleReady:s.fullArticleReady,releaseMode:s.releaseMode,publicationState:s.publication_state,correctionNote:s.correction_note,correctedAt:s.corrected_at,source:{name:src?.name,country:src?.country_code,region:src?.region_name,city:src?.city_name,language:src?.source_language}};
  })});
 }catch{return reply({ok:false,error:"local_news_inventory_unavailable"},503)}
}
