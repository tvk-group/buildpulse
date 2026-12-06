import {createAdminClient} from "@/lib/supabase/admin";
import {hydrateNewsCards,PUBLIC_STORY_FIELDS,type NewsStoryRow} from "@/lib/buildpulse/news-card-runtime";
import {getSupabasePublicConfig} from "@/lib/supabase/env";

type PublicEdition={
  id:string;edition_type:string;subject:string;preheader:string|null;slug:string;published_at:string|null;
  pdf_path:string|null;public_excerpt:string|null;updated_at?:string|null;body_html?:string|null;
  correction_note?:string|null;corrected_at?:string|null;original_published_at?:string|null;
};

async function runtime(params:Record<string,string>){
  const {url,key,configured}=getSupabasePublicConfig();
  if(!configured)return null;
  const endpoint=new URL(`${url}/functions/v1/buildpulse-content-runtime`);
  for(const [k,v] of Object.entries(params))if(v)endpoint.searchParams.set(k,v);
  const response=await fetch(endpoint,{cache:"no-store",headers:{apikey:key}}).catch(()=>null);
  if(!response?.ok)return null;
  return response.json().catch(()=>null);
}

export async function listPublicEditions(options:{limit?:number;q?:string;type?:string;from?:string;to?:string}={}):Promise<PublicEdition[]>{
  const data=await runtime({action:"list",limit:String(options.limit??100),q:options.q??"",type:options.type??"",from:options.from??"",to:options.to??""});
  return Array.isArray(data?.editions)?data.editions:[];
}
export async function latestPublicEditions(limit=7):Promise<PublicEdition[]>{
  const data=await runtime({action:"latest",limit:String(limit)});
  return Array.isArray(data?.editions)?data.editions:[];
}
export type PublicStory={
  id:string;title:string;summary:string|null;canonicalSourceUrl:string;imageUrl?:string|null;publishedAt:string|null;
  category:string|null;editorialScore:number|null;verifiedAt:string;sourceName:string;sourceLanguage:string|null;publicationState?:"active"|"corrected"|"withheld";correctionNote?:string|null;correctedAt?:string|null;requestedLocale?:string|null;localized?:boolean;localizationState?:string|null;fullArticleReady?:boolean;releaseMode?:"automated_machine_translation"|"human_reviewed"|null;originalTitle?:string;originalSummary?:string|null;
};
export async function listVerifiedStories(options:{limit?:number;category?:string;sinceHours?:number;locale?:string}={}):Promise<PublicStory[]>{
  const db=createAdminClient();
  if(!db)throw new Error("news_database_unavailable");
  const raw=options.limit??20;
  const limit=Number.isFinite(raw)?Math.max(1,Math.min(240,Math.floor(raw))):20;
  let query=db.from("buildpulse_stories").select(PUBLIC_STORY_FIELDS).eq("verification_state","verified").in("publication_state",["active","corrected"]).not("verified_at","is",null).not("verified_by","is",null).not("canonical_source_url","is",null).order("editorial_score",{ascending:false,nullsFirst:false}).order("published_at",{ascending:false,nullsFirst:false}).order("id",{ascending:true}).limit(limit);
  if(options.category)query=query.eq("category",options.category.slice(0,80));
  const hours=options.sinceHours??0;
  if(Number.isFinite(hours)&&hours>0)query=query.gte("published_at",new Date(Date.now()-Math.min(hours,720)*3600000).toISOString());
  const {data,error}=await query;if(error)throw new Error("news_inventory_unavailable");
  const rows=(data??[]) as unknown as NewsStoryRow[];
  if(!rows.length)return [];
  const sourceIds=[...new Set(rows.map(s=>s.source_id).filter(Boolean))];
  const sources=await db.from("buildpulse_sources").select("id,name,source_language").in("id",sourceIds);
  if(sources.error)throw new Error("news_sources_unavailable");
  const sourceMap=new Map((sources.data??[]).map(s=>[s.id,s]));
  const cards=await hydrateNewsCards(db,rows,options.locale);
  return cards.map(s=>({id:s.id,title:s.title,summary:s.summary,originalTitle:s.originalTitle,originalSummary:s.originalSummary,imageUrl:s.imageUrl,fullArticleReady:s.fullArticleReady,requestedLocale:s.requestedLocale,localized:s.localized,localizationState:s.localizationState,releaseMode:s.releaseMode,canonicalSourceUrl:s.canonical_source_url,publishedAt:s.published_at,category:s.category,editorialScore:s.editorial_score??null,verifiedAt:s.verified_at,sourceName:sourceMap.get(s.source_id)?.name??"Source",sourceLanguage:sourceMap.get(s.source_id)?.source_language??null,publicationState:s.publication_state,correctionNote:s.correction_note??null,correctedAt:s.corrected_at??null}));
}
export async function getPublicEdition(slug:string):Promise<PublicEdition|null>{
  const data=await runtime({action:"get",slug});
  return data?.edition??null;
}
export function publicEditionPdfRuntimeUrl(slug:string){
  const {url,configured}=getSupabasePublicConfig();
  if(!configured)return "#";
  const endpoint=new URL(`${url}/functions/v1/buildpulse-content-runtime`);
  endpoint.searchParams.set("action","pdf");endpoint.searchParams.set("slug",slug);
  return endpoint.toString();
}
