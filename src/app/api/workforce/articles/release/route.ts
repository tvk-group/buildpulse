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
 if(!id||!uuid.test(id))return reply({ok:false,error:"invalid_article_id"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 try{const review=await reviewableOriginalArticle(db,id);return reply({ok:true,article:review.article,evidence:review.source.evidence,revision:review.revision,sourceRevision:review.source.revision})}
 catch{return reply({ok:false,error:"article_review_unavailable"},409)}
}
export async function POST(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(roles);if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 const body=await req.json().catch(()=>null);
 if(!body||typeof body.articleId!=="string"||!uuid.test(body.articleId)||typeof body.revision!=="string"||!/^[a-f0-9]{64}$/.test(body.revision)||body.decision!=="publish"||typeof body.notes!=="string"||body.notes.trim().length<2||body.notes.length>2000)return reply({ok:false,error:"invalid_request"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 try{return reply({ok:true,...await publishReviewedOriginalArticle(db,body.articleId,body.revision,auth.userId,body.notes.trim())})}
 catch{return reply({ok:false,error:"publication_not_confirmed"},409)}
}
