import {NextRequest,NextResponse} from "next/server";
import {createHash} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
import {IntakeError,readMachineJson,validateMachineSubmission} from "@/lib/buildpulse/machine-intake";

export const runtime="nodejs";
function fingerprint(req:NextRequest){
 // The ingress must overwrite untrusted forwarding headers. This is an abuse-control hint, not identity.
 const ip=(req.headers.get("x-forwarded-for")||"").split(",")[0].trim();
 const ua=req.headers.get("user-agent")||"";
 return createHash("sha256").update(ip+"|"+ua+"|buildpulse-machine-intake-v1").digest("hex");
}
function respond(body:unknown,status:number,extra:Record<string,string>={}){
 return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store",...extra}});
}
export async function POST(req:NextRequest){
 const db=createAdminClient();if(!db)return respond({ok:false,error:"unavailable"},503);
 const {data:allowed,error:rateError}=await db.rpc("buildpulse_claim_machine_intake",{p_fingerprint:fingerprint(req),p_limit:5,p_window_minutes:60});
 if(rateError)return respond({ok:false,error:"intake_unavailable"},503);
 if(allowed!==true)return respond({ok:false,error:"rate_limited"},429,{"Retry-After":"3600"});
 let submission:ReturnType<typeof validateMachineSubmission>;
 try{submission=validateMachineSubmission(await readMachineJson(req))}
 catch(error){if(error instanceof IntakeError)return respond({ok:false,error:error.code},error.status);return respond({ok:false,error:"invalid_submission"},400)}
 const {data,error}=await db.from("buildpulse_machine_submissions").insert(submission).select("id,status,created_at").single();
 if(error||!data)return respond({ok:false,error:"submission_failed"},500);
 return respond({ok:true,submission:data,publication:"human_review_required"},202);
}
