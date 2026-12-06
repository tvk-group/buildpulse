export const ARTICLE_LOCALES=["en","de","fr","tr","es","it","pt","ru","pl","nl","sv","no","fi","da","ro","hu","cs","el","bg","uk","zh","ja","ko","ar","hi"] as const;
export type ArticleLocale=typeof ARTICLE_LOCALES[number];
export function articleLocale(value:unknown):ArticleLocale|null {
 if(typeof value!=="string")return null;
 const v=value.trim().toLowerCase().split("-")[0];
 return (ARTICLE_LOCALES as readonly string[]).includes(v)?v as ArticleLocale:null;
}
export type ArticleText={headline:string;dek:string|null;body_markdown:string;key_facts:unknown;why_it_matters:string|null;context:string|null};
export type Segment={id:string;text:string};
export function articleSegments(a:ArticleText):Segment[]{
 const out:Segment[]=[];
 function add(id:string,value:unknown){if(typeof value==="string"&&value.trim())out.push({id,text:value.trim()})}
 add("headline",a.headline);add("dek",a.dek);
 const paragraphs=a.body_markdown.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
 for(const [i,p] of paragraphs.entries())add("body_"+i,p);
 if(Array.isArray(a.key_facts))for(const [i,f] of a.key_facts.entries()){
  if(typeof f==="string")add("fact_"+i,f);
  else if(f&&typeof f==="object"&&typeof f.text==="string")add("fact_"+i,f.text);
  else throw new Error("unsupported_fact_shape");
 }
 add("why",a.why_it_matters);add("context",a.context);
 if(!out.some(x=>x.id==="headline")||!out.some(x=>x.id.startsWith("body_")))throw new Error("article_incomplete");
 if(out.length>100||out.some(x=>x.text.length>3500)||out.reduce((n,x)=>n+x.text.length,0)>35000)throw new Error("article_translation_limit");
 return out;
}
export function translationBatches(segments:Segment[],limit=3500):Segment[][]{
 const batches:Segment[][]=[];let current:Segment[]=[],size=0;
 for(const s of segments){const n=s.text.length+s.id.length+32;if(n>limit)throw new Error("segment_too_large");if(size+n>limit&&current.length){batches.push(current);current=[];size=0}current.push(s);size+=n}
 if(current.length)batches.push(current);return batches;
}
export function validateTranslationBatch(expected:Segment[],value:unknown):Segment[]{
 if(!Array.isArray(value)||value.length!==expected.length)throw new Error("translation_segment_count");
 return expected.map((s,i)=>{
  const v=value[i];if(!v||v.id!==s.id||typeof v.text!=="string"||!v.text.trim()||v.text.length>10000)throw new Error("translation_segment_invalid");
  return {id:s.id,text:v.text.trim()};
 });
}
export function assembleArticleTranslation(source:Segment[],translated:Segment[]){
 const parts=validateTranslationBatch(source,translated);
 const values=new Map(parts.map(x=>[x.id,x.text]));
 return {title:values.get("headline")!,summary:values.get("dek")??null,body_text:parts.filter(x=>x.id.startsWith("body_")).map(x=>x.text).join("\n\n"),key_facts:parts.filter(x=>x.id.startsWith("fact_")).map(x=>x.text),why_it_matters:values.get("why")??null,context:values.get("context")??null,segment_count:parts.length};
}
export function isPublicArticle(a:{generation_state?:unknown;published_at?:unknown;body_markdown?:unknown}|null|undefined):boolean{
 return a?.generation_state==="published"&&typeof a.published_at==="string"&&Number.isFinite(Date.parse(a.published_at))&&Date.parse(a.published_at)<=Date.now()&&typeof a.body_markdown==="string"&&!!a.body_markdown.trim();
}
export function safeArticleHero(a:{hero_image_url?:unknown;hero_image_rights_status?:unknown;hero_image_attribution?:unknown}):string|null{
 if(!["source_permitted","licensed","public_domain","buildpulse_owned"].includes(String(a.hero_image_rights_status))||typeof a.hero_image_url!=="string")return null;
 if(a.hero_image_rights_status!=="buildpulse_owned"&&!(typeof a.hero_image_attribution==="string"&&a.hero_image_attribution.trim()))return null;
 try{const u=new URL(a.hero_image_url);return u.protocol==="https:"&&!u.username&&!u.password?u.toString():null}catch{return null}
}
