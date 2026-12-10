import {buildPulsePublicUrl} from "@/lib/buildpulse/public-origin";
import {internalStoryHref} from "@/lib/buildpulse/news-card-policy";
import {listVerifiedStories} from "@/lib/buildpulse/public-content";
import {escapeFeedXml as esc,publicFeedSourceUrl,feedPublicationDate} from "@/lib/buildpulse/feed-xml-policy";
export async function GET(){
 try{
  const now=Date.now();
  const rows=await listVerifiedStories({limit:50,sinceHours:168});
  const items=rows.flatMap(x=>{
   const source=publicFeedSourceUrl(x.canonicalSourceUrl);
   const date=feedPublicationDate(x.publishedAt??x.verifiedAt,now);
   if(x.publicationState==="withheld"||!source||!date||!x.title.trim())return [];
   const link=buildPulsePublicUrl(internalStoryHref(x.id,"original"));
   return ['<item><title>'+esc(x.title)+'</title><link>'+esc(link)+'</link><guid isPermaLink="true">'+esc(link)+'</guid><pubDate>'+date+'</pubDate><description>'+esc(x.summary??"")+'</description><source url="'+esc(source)+'">'+esc(x.sourceName)+'</source></item>'];
  }).join("");
  return new Response('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>BuildPulse</title><link>'+esc(buildPulsePublicUrl())+'</link><description>Global Technology &amp; Digital Intelligence</description><lastBuildDate>'+new Date(now).toUTCString()+'</lastBuildDate>'+items+'</channel></rss>',{headers:{"content-type":"application/rss+xml; charset=utf-8","cache-control":"public, s-maxage=300"}});
 }catch{return new Response("RSS feed temporarily unavailable",{status:503,headers:{"cache-control":"no-store"}})}
}
