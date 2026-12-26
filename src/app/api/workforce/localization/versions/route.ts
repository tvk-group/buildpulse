import {readWorkforceJson} from "@/lib/buildpulse/workforce-json-policy";
import {publishedArticleInput} from "@/lib/buildpulse/full-article-localization";
import {validateEditorialReview} from "@/lib/buildpulse/editorial-review-policy";
import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const roles=["founder","admin","editorial"] as const;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(roles);if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE!=="1")return reply({ok:false,error:"queue_not_enabled"},503);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const id=req.nextUrl.searchParams.get("id");
 if(id!==null&&!uuid.test(id))return reply({ok:false,error:"invalid_version"},400);
 if(id){
  const row=await db.from("buildpulse_full_translation_versions").select("job_id,story_id,article_id,locale,article_revision,release_state,payload,release_mode,created_at").eq("job_id",id).maybeSingle();
  if(row.error)return reply({ok:false,error:"version_lookup_failed"},503);
  if(!row.data)return reply({ok:false,error:"not_found"},404);
  if(row.data.release_state!=="review")return reply({ok:false,error:"version_not_reviewable"},409);
  try{const source=await publishedArticleInput(db,row.data.story_id);if(source.revision!==row.data.article_revision||source.article.id!==row.data.article_id)return reply({ok:false,error:"source_revision_changed"},409);const {headline,dek,body_markdown,key_facts,why_it_matters,context}=source.article;return reply({ok:true,version:row.data,original:{headline,dek,body_markdown,key_facts,why_it_matters,context}})}catch{return reply({ok:false,error:"source_article_unavailable"},409)}
 }
 const pending=await db.from("buildpulse_full_translation_versions").select("job_id,story_id,locale,article_revision,created_at").eq("release_state","review").order("created_at",{ascending:true}).order("job_id",{ascending:true}).limit(50);
 return pending.error?reply({ok:false,error:"review_inventory_failed"},503):reply({ok:true,versions:pending.data??[]});
}
export async function POST(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(roles);if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_VERSIONED_TRANSLATION_QUEUE!=="1")return reply({ok:false,error:"queue_not_enabled"},503);
 const parsed=await readWorkforceJson(req);if(!parsed.ok)return reply({ok:false,error:parsed.error},parsed.status);
 const b=validateEditorialReview(parsed.value,"translation");if(!b)return reply({ok:false,error:"invalid_request"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"database_unavailable"},503);
 const version=await db.from("buildpulse_full_translation_versions").select("article_revision,release_state").eq("job_id",b.id).maybeSingle();
 if(version.error)return reply({ok:false,error:"version_lookup_failed"},503);
 if(!version.data||version.data.article_revision!==b.revision||version.data.release_state!=="review")return reply({ok:false,error:"revision_or_state_changed"},409);
 const r=await db.rpc("bp_full_translation_review",{p_version:b.id,p_actor:auth.userId,p_decision:b.decision,p_notes:b.notes});
 if(r.error)return reply({ok:false,error:"review_failed"},503);
 if(r.data?.kind==="forbidden")return reply({ok:false,error:"forbidden"},403);
 if(r.data?.kind!=="reviewed"||r.data?.state!==(b.decision==="approve"?"approved":"rejected"))return reply({ok:false,error:"review_not_confirmed"},409);
 return reply({ok:true,state:r.data.state,versionId:b.id,revision:b.revision});
}
