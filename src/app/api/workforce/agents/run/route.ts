import {NextRequest,NextResponse} from "next/server";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {executeBuildPulseAgent} from "@/lib/buildpulse/agent-runtime";
import type {ReadOnlyAgentAction} from "@/lib/buildpulse/read-only-agent-policy";
const readOnlyActions=["health_check","check_routes","inspect_source_health"] as const;
export async function POST(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(["founder","admin","engineering","editorial","finance","moderation"]);
 if(!auth.ok)return NextResponse.json({ok:false,error:auth.reason},{status:auth.reason==="mfa_required"?403:401});
 const body=await req.json().catch(()=>null);
 if(!body||typeof body.agent!=="string"||!/^[-a-z0-9]{1,100}$/.test(body.agent)||typeof body.input!=="string"||body.input.trim().length<1||body.input.length>20000)return NextResponse.json({ok:false,error:"invalid_request"},{status:400});
 let action:ReadOnlyAgentAction|undefined;
 if(body.action!==undefined){
  if(!readOnlyActions.includes(body.action))return NextResponse.json({ok:false,error:"unsupported_action"},{status:400});
  if(!auth.roles.some(r=>r==="founder"||r==="admin"||r==="engineering"))return NextResponse.json({ok:false,error:"action_role_required"},{status:403});
  action=body.action;
 }
 try{return NextResponse.json({ok:true,...await executeBuildPulseAgent(body.agent,body.input,"workforce",auth.userId,action)},{headers:{"Cache-Control":"no-store"}})}
 catch{return NextResponse.json({ok:false,error:"agent_run_failed"},{status:500,headers:{"Cache-Control":"no-store"}})}
}
