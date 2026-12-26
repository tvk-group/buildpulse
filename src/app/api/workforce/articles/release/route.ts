import {readWorkforceJson} from "@/lib/buildpulse/workforce-json-policy";
import {validateEditorialReview} from "@/lib/buildpulse/editorial-review-policy";
import {NextRequest,NextResponse} from "next/server";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {createAdminClient} from "@/lib/supabase/admin";
import {reviewableOriginalArticle,publishReviewedOriginalArticle} from "@/lib/buildpulse/story-article-publication";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const roles=["founder","admin","editorial"] as const;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(roles);if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 const id=req.nextUrl.searchParams.get("id");
 if(id!==null&&!uuid.test(id))return reply({ok:false,error:"invalid_article_id"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 if(id===null){const rows=await db.from("buildpulse_story_articles").select("id,story_id,headline,generated_at").eq("generation_state","review").eq("generated_by","buildpulse-original-report-v2").is("published_at",null).order("generated_at",{ascending:true}).order("id").limit(50);return rows.error?reply({ok:false,error:"review_inventory_failed"},503):reply({ok:true,articles:rows.data??[]});}
 try{const review=await reviewableOriginalArticle(db,id);return reply({ok:true,article:review.article,evidence:review.source.evidence,revision:review.revision,sourceRevision:review.source.revision})}
 catch{return reply({ok:false,error:"article_review_unavailable"},409)}
}
export async function POST(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(roles);if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 const parsed=await readWorkforceJson(req);if(!parsed.ok)return reply({ok:false,error:parsed.error},parsed.status);
 const body=validateEditorialReview(parsed.value,"article");if(!body)return reply({ok:false,error:"invalid_request"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 try{return reply({ok:true,...await publishReviewedOriginalArticle(db,body.id,body.revision,auth.userId,body.notes)})}
 catch{return reply({ok:false,error:"publication_not_confirmed"},409)}
}
