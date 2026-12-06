import {createAdminClient} from "@/lib/supabase/admin";
import {sourceVerifiedAfterCorrection} from "@/lib/buildpulse/correction-policy";
import {articleLocale,isPublicArticle} from "@/lib/buildpulse/article-translation-policy";
import {releasedArticleMatchesSource} from "@/lib/buildpulse/article-revision";
import {buildPulsePublicUrl} from "@/lib/buildpulse/public-origin";
import type {NewsIndexEntry} from "@/lib/buildpulse/news-index-policy";

export async function listRecentOriginalNews(now=Date.now()):Promise<NewsIndexEntry[]>{
 const db=createAdminClient();if(!db)throw new Error("news_index_database_unavailable");
 const since=new Date(now-48*60*60*1000).toISOString();
 const articles=await db.from("buildpulse_story_articles").select("id,story_id,headline,dek,body_markdown,key_facts,why_it_matters,context,generation_state,published_at,generated_by,evidence").eq("generation_state","published").not("published_at","is",null).gte("published_at",since).lte("published_at",new Date(now).toISOString()).order("published_at",{ascending:false}).order("id").limit(1000);
 if(articles.error)throw new Error("news_index_articles_unavailable");
 if(!articles.data?.length)return [];
 const entries:NewsIndexEntry[]=[];
 for(let offset=0;offset<articles.data.length;offset+=100){
  const batch=articles.data.slice(offset,offset+100),ids=batch.map(a=>a.story_id);
  const stories=await db.from("buildpulse_stories").select("id,source_id,verification_state,publication_state,verified_at,verified_by,canonical_source_url,corrected_at").in("id",ids).eq("verification_state","verified").in("publication_state",["active","corrected"]).not("verified_by","is",null);
  if(stories.error)throw new Error("news_index_stories_unavailable");
  const sourceIds=[...new Set((stories.data??[]).map(s=>s.source_id).filter(Boolean))];
  if(!sourceIds.length)continue;
  const sources=await db.from("buildpulse_sources").select("id,source_language").in("id",sourceIds);
  if(sources.error)throw new Error("news_index_sources_unavailable");
  const storyMap=new Map((stories.data??[]).map(s=>[s.id,s])),sourceMap=new Map((sources.data??[]).map(s=>[s.id,s.source_language]));
  for(const a of batch){
   const story=storyMap.get(a.story_id);
   if(!story||!sourceVerifiedAfterCorrection(story)||!isPublicArticle(a)||!releasedArticleMatchesSource(a,story))continue;
   const language=articleLocale(sourceMap.get(story.source_id));
   if(!language||!story.canonical_source_url?.startsWith("https://"))continue;
   entries.push({id:a.story_id,title:a.headline,language,publishedAt:a.published_at,url:buildPulsePublicUrl("story/"+encodeURIComponent(a.story_id)+"?lang=original")});
  }
 }
 return entries;
}
