import {readWorkforceJson} from "@/lib/buildpulse/workforce-json-policy";
import {NextRequest,NextResponse} from "next/server";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {createAdminClient} from "@/lib/supabase/admin";
import {parseAgentDecision,confirmedAgentDecision,validReviewDetail} from "@/lib/buildpulse/agent-review-policy";
export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(["founder","admin"]);
 if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL!=="1")return reply({ok:false,error:"atomic_agent_control_not_enabled"},503);
 const id=req.nextUrl.searchParams.get("id");
 if(!id||!uuid.test(id))return reply({ok:false,error:"invalid_approval"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"unavailable"},503);
 const r=await db.rpc("bp_agent_review_detail",{p_approval:id,p_actor:auth.userId});
 if(r.error)return reply({ok:false,error:"review_unavailable"},503);
 if(r.data?.kind==="forbidden")return reply({ok:false,error:"forbidden"},403);
 if(r.data?.kind==="not_found")return reply({ok:false,error:"not_found"},404);
 if(!validReviewDetail(r.data,id))return reply({ok:false,error:"not_reviewable"},409);
 return reply({ok:true,...r.data});
}
export async function POST(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(["founder","admin"]);
 if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL!=="1")return reply({ok:false,error:"atomic_agent_control_not_enabled"},503);
 const parsed=await readWorkforceJson(req);if(!parsed.ok)return reply({ok:false,error:parsed.error},parsed.status);
 const input=parseAgentDecision(parsed.value);
 if(!input)return reply({ok:false,error:"invalid_request"},400);
 const db=createAdminClient();if(!db)return reply({ok:false,error:"unavailable"},503);
 const r=await db.rpc("bp_agent_decide",{p_approval:input.approvalId,p_actor:auth.userId,p_revision:input.revision,p_decision:input.decision,p_notes:input.notes});
 if(r.error)return reply({ok:false,error:"decision_failed"},503);
 if(r.data?.kind==="forbidden")return reply({ok:false,error:"forbidden"},403);
 if(!confirmedAgentDecision(r.data,input))return reply({ok:false,error:"decision_not_confirmed"},409);
 return reply({ok:true,...r.data,message:"Decision recorded; no proposed action was executed."});
}
