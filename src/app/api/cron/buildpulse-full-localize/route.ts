import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {ARTICLE_LOCALES,articleLocale} from "@/lib/buildpulse/article-translation-policy";
import {draftFullArticleLocalization} from "@/lib/buildpulse/full-article-localization";
export const runtime="nodejs";
export const dynamic="force-dynamic";
function reply(body:unknown,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}})}
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET?.trim();if(!secret||req.headers.get("authorization")!==`Bearer ${secret}`)return reply({ok:false,error:"unauthorized"},401);
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1")return reply({ok:false,error:"use_versioned_translation_queue"},409);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const requested=req.nextUrl.searchParams.get("locale");const target=requested===null?null:articleLocale(requested);
 if(requested!==null&&!target)return reply({ok:false,error:"invalid_locale"},400);
 const raw=req.nextUrl.searchParams.get("offset")??"0";if(!/^\d{1,6}$/.test(raw))return reply({ok:false,error:"invalid_offset"},400);
 const offset=Number(raw);const locales=target?[target]:ARTICLE_LOCALES;
 const {data:articles,error}=await db.from("buildpulse_story_articles").select("story_id,published_at").eq("generation_state","published").not("published_at","is",null).lte("published_at",new Date().toISOString()).order("published_at",{ascending:false}).order("story_id",{ascending:true}).range(offset,offset+19);
 if(error)return reply({ok:false,error:"published_inventory_failed"},503);
 if(!articles?.length)return reply({ok:true,attempted:0,nextOffset:0,reason:"end_of_inventory"});
 const ids=articles.map(a=>a.story_id);
 const {data:existing,error:lookupError}=await db.from("buildpulse_story_localizations").select("story_id,locale,body_text,translation_state,provenance").in("story_id",ids).in("locale",[...locales]);
 if(lookupError)return reply({ok:false,error:"translation_inventory_failed"},503);
 const map=new Map((existing??[]).map(x=>[x.story_id+"|"+x.locale,x]));
 for(const article of articles){
  for(const locale of locales){
   const row=map.get(article.story_id+"|"+locale);
   if(row&&(!["draft","review"].includes(row.translation_state)||row.body_text?.trim()&&row.provenance?.coverage==="full_article_v1"))continue;
   try{
    const result=await draftFullArticleLocalization(article.story_id,locale);
    return reply({ok:true,attempted:1,storyId:article.story_id,locale,result,nextOffset:offset});
   }catch{return reply({ok:false,attempted:1,storyId:article.story_id,locale,error:"full_translation_failed",nextOffset:offset},502)}
  }
 }
 return reply({ok:true,attempted:0,nextOffset:articles.length===20?offset+20:0,reason:"page_complete_or_editorially_finalized"});
}
