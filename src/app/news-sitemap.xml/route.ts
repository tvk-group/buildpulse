import {listTechnologyArticles} from "@/lib/buildpulse/technology-content";
import {buildPulsePublicUrl} from "@/lib/buildpulse/public-origin";
import {listRecentOriginalNews} from "@/lib/buildpulse/news-index-runtime";
import {newsIndexEntries,xmlText,type NewsIndexEntry} from "@/lib/buildpulse/news-index-policy";
export const dynamic="force-dynamic";
export async function GET(){
 try{
  const [technology,original]=await Promise.all([listTechnologyArticles(100),listRecentOriginalNews()]);
  const tech:NewsIndexEntry[]=technology.filter(x=>typeof x.published_at==="string").map(x=>({id:x.slug,title:x.title,language:"en",publishedAt:x.published_at!,url:buildPulsePublicUrl("technology/"+encodeURIComponent(x.slug))}));
  const urls=newsIndexEntries([...original,...tech]).map(x=>"<url><loc>"+xmlText(x.url)+"</loc><news:news><news:publication><news:name>BuildPulse</news:name><news:language>"+xmlText(x.language)+"</news:language></news:publication><news:publication_date>"+new Date(x.publishedAt).toISOString()+"</news:publication_date><news:title>"+xmlText(x.title)+"</news:title></news:news></url>").join("");
  return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">'+urls+"</urlset>",{headers:{"content-type":"application/xml; charset=utf-8","cache-control":"public, max-age=60"}});
 }catch{return new Response("News index temporarily unavailable",{status:503,headers:{"cache-control":"no-store"}})}
}
