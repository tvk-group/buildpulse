import {sourceVerifiedAfterCorrection} from "@/lib/buildpulse/correction-policy";
import {createAdminClient} from "@/lib/supabase/admin";
import {articleLocale,isPublicArticle,safeArticleHero} from "@/lib/buildpulse/article-translation-policy";
import {articleRevision,releasedArticleMatchesSource} from "@/lib/buildpulse/article-revision";
import {approvedFullTranslation} from "@/lib/buildpulse/translation-public-policy";
import {newsCardPresentation,type TranslationCard} from "@/lib/buildpulse/news-card-policy";
type Db=NonNullable<ReturnType<typeof createAdminClient>>;
export type NewsStoryRow={id:string;title:string;summary:string|null;verified_at:string;corrected_at?:string|null;canonical_source_url:string;source_id:string;category:string|null;published_at:string|null;editorial_score?:number|null;verification_state:"verified";publication_state:"active"|"corrected";correction_note?:string|null};
export const PUBLIC_STORY_FIELDS="id,title,summary,verified_at,corrected_at,canonical_source_url,source_id,category,published_at,editorial_score,verification_state,publication_state,correction_note";
const articleFields="id,story_id,headline,dek,body_markdown,key_facts,why_it_matters,context,generation_state,published_at,generated_by,evidence,hero_image_url,hero_image_rights_status,hero_image_attribution";
function eligibleSourceUrl(url:string){try{const u=new URL(url);return u.protocol==="https:"&&!u.username&&!u.password}catch{return false}}
export async function hydrateNewsCards(db:Db,input:NewsStoryRow[],localeInput?:string|null){
 const locale=articleLocale(localeInput),stories=input.filter(s=>eligibleSourceUrl(s.canonical_source_url)&&sourceVerifiedAfterCorrection(s));
 if(!stories.length)return [];
 // Use small bounded batches so public reads cannot request the entire translation archive.
 const result=[];
 for(let offset=0;offset<stories.length;offset+=25){
  const batch=stories.slice(offset,offset+25),ids=batch.map(s=>s.id);
  const articles=await db.from("buildpulse_story_articles").select(articleFields).in("story_id",ids).eq("generation_state","published").not("published_at","is",null).lte("published_at",new Date().toISOString());
  if(articles.error)throw new Error("published_article_inventory_unavailable");
  const byStory=new Map((articles.data??[]).map(a=>[a.story_id,a]));
  const candidates=batch.map(s=>{
   const a=byStory.get(s.id);
   if(!a||!isPublicArticle(a)||!releasedArticleMatchesSource(a,s))return {s,article:null,revision:null};
   try{return {s,article:a,revision:articleRevision(a,s)}}catch{return {s,article:a,revision:null}}
  });
  const active=candidates.filter(x=>x.article&&x.revision);
  const localized=new Map<string,TranslationCard>();
  if(locale&&active.length){
   if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1"){
    // Current revision filter avoids loading superseded bodies for each story.
    const v=await db.from("buildpulse_full_translation_versions").select("story_id,article_id,locale,article_revision,release_state,payload,release_mode,reviewed_at").in("article_id",active.map(x=>x.article!.id)).in("article_revision",active.map(x=>x.revision!)).eq("locale",locale).eq("release_state","approved");
    if(v.error)throw new Error("translation_inventory_unavailable");
    for(const x of active){
     const record=(v.data??[]).find(r=>r.story_id===x.s.id&&r.article_id===x.article!.id&&r.article_revision===x.revision);
     const full=approvedFullTranslation(record,{storyId:x.s.id,articleId:x.article!.id,locale,revision:x.revision!});
     if(full)localized.set(x.s.id,full);
    }
   }else{
    const v=await db.from("buildpulse_story_localizations").select("story_id,title,summary,body_text,provenance").in("story_id",active.map(x=>x.s.id)).eq("locale",locale).eq("translation_state","approved");
    if(v.error)throw new Error("translation_inventory_unavailable");
    for(const x of active){
     const r=(v.data??[]).find(v=>v.story_id===x.s.id),p=r?.provenance;
     if(r&&typeof r.title==="string"&&r.title.trim()&&typeof r.body_text==="string"&&r.body_text.trim()&&p?.article_revision===x.revision&&p?.coverage==="full_article_v1")localized.set(x.s.id,{title:r.title,summary:typeof r.summary==="string"?r.summary:null,release_mode:p.release_mode==="automated_machine_translation"?"automated_machine_translation":"human_reviewed"});
    }
   }
  }
  for(const {s,article} of candidates){
   const card=newsCardPresentation(s,article?{headline:article.headline,dek:article.dek,imageUrl:safeArticleHero(article)}:null,localized.get(s.id)??null,locale);
   result.push({...s,...card,originalTitle:s.title,originalSummary:s.summary});
  }
 }
 return result;
}
