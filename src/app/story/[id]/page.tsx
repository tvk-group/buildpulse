import {sourceVerifiedAfterCorrection} from "@/lib/buildpulse/correction-policy";
import {approvedFullTranslation} from "@/lib/buildpulse/translation-public-policy";
import {cookies} from "next/headers";
import {articleLocale,ARTICLE_LOCALES,isPublicArticle,safeArticleHero} from "@/lib/buildpulse/article-translation-policy";
import {articleRevision,releasedArticleMatchesSource} from "@/lib/buildpulse/article-revision";
import Link from "next/link";
import {notFound} from "next/navigation";
import {createAdminClient} from "@/lib/supabase/admin";
import {LocalizedDate} from "@/components/buildpulse/LocalizedValue";

export const dynamic="force-dynamic";

export default async function StoryPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{lang?:string|string[]}>}){
 const {id}=await params;const query=await searchParams;const requested=articleLocale(query.lang)??articleLocale((await cookies()).get("bp_locale")?.value); if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))notFound();
 const db=createAdminClient();if(!db)throw new Error("News service unavailable");
 const {data:s,error:storyError}=await db.from("buildpulse_stories").select("id,title,summary,category,published_at,verified_at,canonical_source_url,image_url,source_id,verification_state,publication_state,correction_note,corrected_at").eq("id",id).eq("verification_state","verified").in("publication_state",["active","corrected"]).not("verified_at","is",null).not("verified_by","is",null).not("canonical_source_url","is",null).maybeSingle();
 if(storyError)throw new Error("News service unavailable");
 if(!s)notFound();
 const fresh=sourceVerifiedAfterCorrection(s);
 const [{data:source,error:sourceError},{data:original,error:articleError}]=await Promise.all([
  db.from("buildpulse_sources").select("name,base_url").eq("id",s.source_id).maybeSingle(),
  db.from("buildpulse_story_articles").select("id,headline,dek,body_markdown,key_facts,why_it_matters,context,evidence,hero_image_url,hero_image_attribution,hero_image_rights_status,generation_state,published_at,generated_by").eq("story_id",id).eq("generation_state","published").not("published_at","is",null).lte("published_at",new Date().toISOString()).order("published_at",{ascending:false,nullsFirst:false}).limit(1).maybeSingle()
 ]);
 if(sourceError||articleError)throw new Error("News article unavailable");
 let article=fresh&&original&&isPublicArticle(original)&&releasedArticleMatchesSource(original,s)?original:null;
 let translated=false;let releaseMode:string|null=null;
 if(article&&requested&&query.lang!=="original"){
  try{
   const revision=articleRevision(article,s);
   if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE==="1"){
    const version=await db.from("buildpulse_full_translation_versions").select("story_id,article_id,locale,article_revision,release_state,payload,release_mode,reviewed_at").eq("story_id",id).eq("article_id",article.id).eq("locale",requested).eq("article_revision",revision).eq("release_state","approved").maybeSingle();
    const full=version.error?null:approvedFullTranslation(version.data,{storyId:id,articleId:article.id,locale:requested,revision});
    if(full){article={...article,headline:full.title,dek:full.summary,body_markdown:full.body_text,key_facts:full.key_facts,why_it_matters:full.why_it_matters,context:full.context};translated=true;releaseMode=full.release_mode;}
   }else{
   const {data:loc}=await db.from("buildpulse_story_localizations").select("title,summary,body_text,provenance").eq("story_id",id).eq("locale",requested).eq("translation_state","approved").maybeSingle();
   const p=loc?.provenance;
   if(loc?.title&&loc.body_text?.trim()&&p?.article_revision===revision&&p?.coverage==="full_article_v1"){
    article={...article,headline:loc.title,dek:loc.summary,body_markdown:loc.body_text,key_facts:Array.isArray(p.key_facts)?p.key_facts:[],why_it_matters:typeof p.why_it_matters==="string"?p.why_it_matters:null,context:typeof p.context==="string"?p.context:null};translated=true;releaseMode=p.release_mode==="automated_machine_translation"?"automated_machine_translation":"human_reviewed";
   }
   }
  }catch{/* Unsupported or stale translations never replace the published original. */}
 }
 const hero=article?safeArticleHero(article):null;
 const paragraphs=article?.body_markdown?String(article.body_markdown).split(/\n\n+/).filter(Boolean):[];
 const facts=Array.isArray(article?.key_facts)?article.key_facts:[];
 return <main className="mx-auto max-w-[1000px] px-5 py-12">
  <Link href="/archive" className="text-xs font-black text-[#0b6b63]">← BUILDPULSE NEWS</Link>
  <nav aria-label="Article language" className="mt-6 flex flex-wrap gap-2"><Link href={`/story/${id}?lang=original`} className="border rounded px-2 py-1">Original</Link>{ARTICLE_LOCALES.map(lang=><Link key={lang} href={`/story/${id}?lang=${lang}`} hrefLang={lang} className="border rounded px-2 py-1">{lang.toUpperCase()}</Link>)}</nav>{fresh&&requested&&!translated&&query.lang!=="original"?<p className="mt-4 text-sm">A reviewed full translation in {requested.toUpperCase()} is not available. Showing available original reporting.</p>:null}<p className="mt-8 text-xs font-black uppercase tracking-[.16em] text-[#0b6b63]">{s.category||"News"} · {fresh?(article?"PUBLISHED REPORT":"VERIFIED BRIEF"):"CORRECTION PENDING"}</p>
  <h1 className="mt-4 text-5xl font-black leading-[1.02] tracking-[-.04em] md:text-7xl">{fresh?(article?.headline||s.title):"Report awaiting renewed verification"}</h1>
  <p className="mt-6 max-w-3xl text-xl leading-8 text-[#53606b]">{fresh?(article?article.dek:s.summary):"This report has been corrected and is awaiting renewed source verification. Earlier article and translation revisions are not displayed."}</p>
  <div className="mt-5 text-xs font-bold uppercase tracking-widest text-[#65717c]">{s.published_at?<LocalizedDate value={s.published_at}/>:null} · Source evidence: {source?.name||"Verified source"}</div>
  {hero?<figure className="mt-10"><img src={hero} alt="" className="max-h-[620px] w-full rounded-2xl object-cover" referrerPolicy="no-referrer"/>{article?.hero_image_attribution?<figcaption className="mt-2 text-xs text-[#65717c]">{article.hero_image_attribution}</figcaption>:null}</figure>:null}
  {article?<article lang={translated?requested??undefined:undefined} dir={translated&&requested==="ar"?"rtl":undefined} className="mt-10"><div className="mb-8 rounded-2xl border border-[#0b6b63]/20 bg-[#eef4f1] p-5 text-sm leading-6 text-[#35514d]"><strong>{translated?(releaseMode==="automated_machine_translation"?"BuildPulse machine-translated report.":"BuildPulse translated report."):"BuildPulse original report."}</strong> This is an original BuildPulse rendering of the verified source record. The primary source remains linked below for provenance.</div>
   {facts.length?<section className="border-y border-black/15 py-7"><h2 className="text-xl font-black">Key facts</h2><ul className="mt-4 space-y-3">{facts.map((x:any,i:number)=><li key={i} className="text-base leading-7">• {typeof x==="string"?x:x?.text||JSON.stringify(x)}</li>)}</ul></section>:null}
   <div className="mt-9 space-y-6 text-lg leading-8">{paragraphs.map((p:string,i:number)=><p key={i}>{p}</p>)}</div>
   {article.why_it_matters?<section className="mt-10 rounded-2xl bg-[#eef4f1] p-7"><h2 className="text-2xl font-black">Why it matters</h2><p className="mt-4 text-lg leading-8">{article.why_it_matters}</p></section>:null}
   {article.context?<section className="mt-10"><h2 className="text-2xl font-black">Context</h2><p className="mt-4 text-lg leading-8">{article.context}</p></section>:null}
  </article>:fresh?<section className="mt-10 rounded-2xl border border-black/15 bg-[#fbfaf6] p-8"><h2 className="text-2xl font-black">BuildPulse verified brief</h2><p className="mt-3 leading-7 text-[#53606b]">This verified item is readable here on BuildPulse from the available verified record. A longer source-grounded report may still be under editorial enrichment; the source link below is retained for provenance, not as the only way to read the story.</p></section>:null}
  <section className="mt-12 border-t border-black/15 pt-7"><h2 className="text-lg font-black">Primary source</h2><p className="mt-2 text-sm leading-6 text-[#53606b]">BuildPulse preserves the original source for verification and further reading.</p><a href={`/go/source/${s.id}`} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-black text-[#0b6b63]">{source?.name||"OPEN SOURCE"} ↗</a></section>
  {s.correction_note?<aside className="mt-8 border-l-4 border-black p-5"><strong>Correction:</strong> {s.correction_note}</aside>:null}
 </main>
}
