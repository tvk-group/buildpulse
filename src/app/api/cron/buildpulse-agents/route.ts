import {sameSecret} from "@/lib/buildpulse/legacy-editorial-auth";
import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {executeBuildPulseAgent} from "@/lib/buildpulse/agent-runtime";
import {syncBuildPulseRouteInventory} from "@/lib/buildpulse/route-inventory";

function normalizeScheduleInput(value:unknown):Record<string,unknown>{
 if(value===null||value===undefined)return {};
 if(typeof value==="string"){
  try{const parsed:unknown=JSON.parse(value);return parsed!==null&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed as Record<string,unknown>:{};}catch{return {};}
 }
 return typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
}

function authorized(req:NextRequest){const secret=process.env.CRON_SECRET?.trim();return Boolean(secret&&secret.length>=16&&sameSecret("Bearer "+secret,req.headers.get("authorization")))}

export async function GET(req:NextRequest){
 if(!authorized(req))return NextResponse.json({ok:false,error:"unauthorized"},{status:401});
 if(process.env.BUILDPULSE_ATOMIC_AGENT_CONTROL!=="1"||process.env.BUILDPULSE_AGENT_SCHEDULER_CUTOVER_CONFIRMED!=="1")return NextResponse.json({ok:false,error:"scheduler_cutover_not_confirmed"},{status:503});
 const db=createAdminClient();if(!db)return NextResponse.json({ok:false,error:"service_unavailable"},{status:503});
 let routeInventory:{routes:number}|null=null;
 let routeWorkQueued=0;
 let specializedRouteWorkQueued=0;
 let routeQueueError:string|null=null;
 try{
  routeInventory=await syncBuildPulseRouteInventory();
  const {data:q,error:qErr}=await (db.rpc as any)("buildpulse_queue_incomplete_routes",{p_limit:50});
  if(qErr)throw qErr;
  routeWorkQueued=Number(q??0);
  const {data:sq,error:sqErr}=await (db.rpc as any)("buildpulse_queue_specialized_route_audits",{p_limit:120});
  if(sqErr)throw sqErr;
  specializedRouteWorkQueued=Number(sq??0);
 }catch(e){
  routeQueueError="route_inventory_sync_failed";
  await db.from("buildpulse_job_runs").insert({job_name:"route-inventory-sync",status:"failed",started_at:new Date().toISOString(),finished_at:new Date().toISOString(),error:routeQueueError});
 }
 const {data:claimed,error}=await (db.rpc as any)("buildpulse_claim_due_agent_schedules",{p_limit:1});
 if(error)return NextResponse.json({ok:false,error:"claim_failed"},{status:500});
 const results=[] as any[];
 const startedAt=Date.now();
 for(const s of claimed??[]){
  let status:"completed"|"failed"="completed",detail:any;
  let routeWork:any=null;
  try{
   let agentInput=normalizeScheduleInput(s.input_template);
   if(s.agent_code==="page-completion"){
    const {data:work,error:workErr}=await (db.rpc as any)("buildpulse_claim_route_work",{p_limit:1});
    if(workErr)throw workErr;
    routeWork=Array.isArray(work)?work[0]:null;
    if(!routeWork){detail={status:"idle",message:"No queued route work"};}
    else agentInput={...agentInput,routeWork:{id:routeWork.id,kind:routeWork.kind,priority:routeWork.priority,finding:routeWork.finding},instruction:"Audit this bounded route work item. Produce a concrete remediation proposal and verification plan. Do not deploy, publish, move money, change roles, expose secrets, weaken security, or delete data."};
   }
   if(!detail)detail=await executeBuildPulseAgent(s.agent_code,JSON.stringify(agentInput),"schedule");
   if(detail?.status==="blocked"){status="failed";detail={...detail,error:"agent_admission_blocked"};}
   if(routeWork){
    const next=detail?.status==="blocked"||detail?.status==="failed"||detail?.status==="error"||detail?.status==="cancelled"?"failed":"awaiting_approval";
    const {data:finished,error:finishError}=await (db.rpc as any)("buildpulse_finish_route_work",{p_work_id:routeWork.id,p_claim_token:routeWork.claim_token,p_status:next,p_error:detail?.error??null});
    if(finishError||finished!==true)throw new Error("route_work_finalization_failed");
    if(next==="failed"){
     status="failed";
     detail={...detail,error:detail?.error??"route_agent_execution_failed"};
    }
   }
  }
  catch(e){
   status="failed";detail={error:"agent_failed"};
   if(routeWork?.id&&routeWork?.claim_token){
    try{
     const {error:recoveryError}=await (db.rpc as any)("buildpulse_finish_route_work",{p_work_id:routeWork.id,p_claim_token:routeWork.claim_token,p_status:"failed",p_error:detail.error});
     if(recoveryError)detail.recoveryError="route_work_recovery_failed";
    }catch{detail.recoveryError="route_work_recovery_failed";}
   }
  }
  try{
   const {data:scheduleFinished,error:scheduleFinishError}=await (db.rpc as any)("buildpulse_finish_agent_schedule",{p_schedule_id:s.schedule_id,p_claim_token:s.claim_token,p_status:status});
   if(scheduleFinishError||scheduleFinished!==true)throw new Error("agent_schedule_finalization_failed");
  }catch{
   status="failed";
   detail={...detail,scheduleFinalizationError:"agent_schedule_finalization_failed"};
  }
  results.push({scheduleId:s.schedule_id,agent:s.agent_code,scheduleStatus:status,...detail});
 }
 const failed=results.filter((x:any)=>x.scheduleStatus==="failed").length,awaitingApproval=results.filter((x:any)=>x.status==="awaiting_approval").length;
 const {error:jobLogError}=await db.from("buildpulse_job_runs").insert({job_name:"agent-scheduler",status:failed||routeQueueError?"failed":"ok",started_at:new Date(startedAt).toISOString(),finished_at:new Date().toISOString(),error:routeQueueError??(failed?`${failed} scheduled agent run(s) failed`:null),metrics:{claimed:results.length,failed,awaitingApproval,completed:results.length-failed-awaitingApproval}});
 return NextResponse.json({ok:!routeQueueError&&failed===0&&!jobLogError,jobLogError:jobLogError?"job_ledger_write_failed":null,routeInventory,routeWorkQueued,specializedRouteWorkQueued,routeQueueError,claimed:results.length,failed,awaitingApproval,results},{status:routeQueueError||failed||jobLogError?500:200});
}