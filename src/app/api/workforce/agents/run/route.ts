import {NextRequest,NextResponse} from "next/server";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {executeBuildPulseAgent} from "@/lib/buildpulse/agent-runtime";
import {readOnlyAgentAction} from "@/lib/buildpulse/read-only-agent-policy";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:NextRequest){
 const auth=await requireBuildPulseWorkforce(["founder","admin"]);
 if(!auth.ok)return reply({ok:false,error:auth.reason},403);
 if(process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL!=="1")return reply({ok:false,error:"atomic_agent_control_not_enabled"},503);
 const body=await req.json().catch(()=>null);
 if(!body||typeof body.agent!=="string"||!/^[-a-z0-9]{1,100}$/.test(body.agent)||typeof body.input!=="string"||body.input.trim().length<1||body.input.length>20000)return reply({ok:false,error:"invalid_request"},400);
 const action=readOnlyAgentAction(body.action);
 if(body.action!==undefined&&!action)return reply({ok:false,error:"unsupported_action"},400);
 try{
  const out=await executeBuildPulseAgent(body.agent,body.input,"workforce",auth.userId,action??undefined);
  return reply({ok:out.status!=="blocked",...out},out.status==="blocked"?409:200);
 }catch{return reply({ok:false,error:"agent_run_failed"},503)}
}
