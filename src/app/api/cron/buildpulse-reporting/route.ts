import {reportDraftDisposition} from "@/lib/buildpulse/correction-policy";
import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {draftOriginalStoryArticle} from "@/lib/buildpulse/original-story-reporter";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET?.trim();
 if(!secret||req.headers.get("authorization")!=="Bearer "+secret)return respond({ok:false,error:"unauthorized"},401);
 if(process.env.BUILDPULSE_REPORTING_QUEUE==="1")return respond({ok:false,error:"use_durable_reporting_queue"},409);
 const db=createAdminClient();if(!db)return respond({ok:false,error:"database_unavailable"},503);
 const raw=req.nextUrl.searchParams.get("offset")??"0";
 if(!/^\d{1,6}$/.test(raw))return respond({ok:false,error:"invalid_offset"},400);
 const offset=Number(raw);
 const {data:stories,error}=await db.from("buildpulse_stories").select("id,summary,verification_state,publication_state,verified_at,corrected_at").eq("verification_state","verified").in("publication_state",["active","corrected"]).not("verified_at","is",null).not("verified_by","is",null).not("canonical_source_url","is",null).order("published_at",{ascending:false,nullsFirst:false}).order("id",{ascending:true}).range(offset,offset+29);
 if(error)return respond({ok:false,error:"story_inventory_failed"},503);
 if(!stories?.length)return respond({ok:true,attempted:0,nextOffset:0,reason:"end_of_inventory"});
 const ids=stories.map(s=>s.id);
 const {data:articles,error:articleError}=await db.from("buildpulse_story_articles").select("story_id,generation_state,generated_by,reviewed_at,published_at,updated_at").in("story_id",ids);
 if(articleError)return respond({ok:false,error:"article_inventory_failed"},503);
 const map=new Map((articles??[]).map(a=>[a.story_id,a]));
 for(const [index,story] of stories.entries()){
  if(typeof story.summary!=="string"||story.summary.trim().length<300||story.summary.length>8000)continue;
  const prior=map.get(story.id);
  if(reportDraftDisposition(story,prior??null,process.env.BUILDPULSE_CORRECTED_ARTICLE_HISTORY==="1")==="blocked")continue;
  const nextOffset=offset+index+1;
  try{
   const result=await draftOriginalStoryArticle(story.id);
   return respond({ok:true,attempted:1,storyId:story.id,result,nextOffset});
  }catch(e){
   const code=e instanceof Error?e.message:"";
   if(["insufficient_evidence","primary_evidence_missing","contradicting_evidence","story_not_publishable","source_reverification_required"].includes(code))
    return respond({ok:true,attempted:1,storyId:story.id,result:{status:"skipped",reason:code},nextOffset});
   return respond({ok:false,attempted:1,storyId:story.id,error:"report_generation_failed",nextOffset},502);
  }
 }
 return respond({ok:true,attempted:0,nextOffset:stories.length===30?offset+30:0,reason:"no_eligible_story_in_page"});
}
