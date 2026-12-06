import {cleanPublicChatMessages,type PublicChatMessage} from "@/lib/buildpulse/public-chat-policy";
import {validateProviderConnection,boundedProviderJson,parseProviderAnswer} from "@/lib/buildpulse/ai-provider-transport-policy";
import {estimateReservationTokens,requestOutputLimit,normalizeProviderUsage,confirmedReservation,confirmedSettlement} from "@/lib/buildpulse/ai-reservation-policy";
import {boundedInteger,budgetCountPermits,tokenBudgetPermits,effectiveAiPrivacy,safeNonnegativeInteger} from "@/lib/buildpulse/ai-budget-policy";
import {createAdminClient} from "@/lib/supabase/admin";
export type BuildPulseAiTask="news_draft"|"localize"|"summarize"|"moderation_triage"|"finance_reconcile"|"seo"|"ops"|"public_chat";
export type BuildPulseAiRequest={task:BuildPulseAiTask;system:string;input:string;promptKey?:string;maxOutputTokens?:number;temperature?:number;chatMessages?:PublicChatMessage[]};
export type BuildPulseAiResult={provider:string;model:string;text:string;usage?:Record<string,unknown>};
type Provider="nvidia"|"openai"|"local";
type Privacy="local_only"|"private_preferred"|"standard";
type Cost="low"|"medium"|"high";
type Latency="low"|"medium"|"high";
type Policy={privacy:Privacy;maxCost:Cost;maxLatency:Latency};
const env=(k:string)=>process.env[k]?.trim();
const providers=(v:string):Provider[]=>[...new Set(v.split(",").map(x=>x.trim()).filter((x):x is Provider=>["local","nvidia","openai"].includes(x)))];
const rank={low:0,medium:1,high:2} as const;
const policyDefaults:Record<BuildPulseAiTask,Policy>={
 public_chat:{privacy:"standard",maxCost:"medium",maxLatency:"medium"},
 news_draft:{privacy:"standard",maxCost:"high",maxLatency:"high"},
 localize:{privacy:"standard",maxCost:"medium",maxLatency:"medium"},
 summarize:{privacy:"standard",maxCost:"medium",maxLatency:"medium"},
 moderation_triage:{privacy:"private_preferred",maxCost:"medium",maxLatency:"low"},
 finance_reconcile:{privacy:"local_only",maxCost:"medium",maxLatency:"medium"},
 seo:{privacy:"standard",maxCost:"medium",maxLatency:"medium"},
 ops:{privacy:"private_preferred",maxCost:"medium",maxLatency:"low"}
};
function enumEnv<T extends string>(key:string,allowed:readonly T[],fallback:T):T{const v=env(key) as T|undefined;return v&&allowed.includes(v)?v:fallback}
function taskPolicy(task:BuildPulseAiTask):Policy{const key=task.toUpperCase(),d=policyDefaults[task];return{
 privacy:effectiveAiPrivacy(task,enumEnv("BUILDPULSE_AI_PRIVACY_"+key,["local_only","private_preferred","standard"] as const,d.privacy)),
 maxCost:enumEnv("BUILDPULSE_AI_MAX_COST_"+key,["low","medium","high"] as const,d.maxCost),
 maxLatency:enumEnv("BUILDPULSE_AI_MAX_LATENCY_"+key,["low","medium","high"] as const,d.maxLatency)
}}
function providerCost(p:Provider):Cost{return enumEnv("BUILDPULSE_AI_PROVIDER_COST_"+p.toUpperCase(),["low","medium","high"] as const,p==="local"?"low":"medium")}
function providerLatency(p:Provider):Latency{return enumEnv("BUILDPULSE_AI_PROVIDER_LATENCY_"+p.toUpperCase(),["low","medium","high"] as const,p==="local"?"low":"medium")}
function policyOrder(task:BuildPulseAiTask):Provider[]{const policy=taskPolicy(task),taskKey="BUILDPULSE_AI_PROVIDER_ORDER_"+task.toUpperCase();let configured=providers(env(taskKey)||env("BUILDPULSE_AI_PROVIDER_ORDER")||"local,nvidia,openai");if(!configured.length)return [];if(policy.privacy==="local_only")configured=configured.filter(p=>p==="local");configured=configured.filter(p=>rank[providerCost(p)]<=rank[policy.maxCost]&&rank[providerLatency(p)]<=rank[policy.maxLatency]);if(policy.privacy==="private_preferred")configured=[...configured].sort((a,b)=>Number(a!=="local")-Number(b!=="local"));return configured}
function configuredConnection(p:Provider){
  const base=p==="local"?env("BUILDPULSE_LOCAL_AI_BASE_URL"):p==="nvidia"?env("NVIDIA_NIM_BASE_URL")||"https://integrate.api.nvidia.com/v1":env("OPENAI_BASE_URL")||"https://api.openai.com/v1";
  const key=p==="local"?env("BUILDPULSE_LOCAL_AI_API_KEY"):p==="nvidia"?env("NVIDIA_NIM_API_KEY")||env("NVIDIA_API_KEY"):env("OPENAI_API_KEY");
  const model=p==="local"?env("BUILDPULSE_LOCAL_AI_MODEL"):p==="nvidia"?env("NVIDIA_NIM_MODEL"):env("OPENAI_MODEL");
  // Require an explicitly configured model rather than guessing provider availability.
  return validateProviderConnection(p,{base,key,model},env("BUILDPULSE_LOCAL_AI_ALLOWED_HOSTS"));
}
export function configuredPublicChatProviders(){
 return policyOrder("public_chat").flatMap(provider=>{const connection=configuredConnection(provider);return connection?[{provider,model:connection.model}]:[]});
}
async function budgetAllowed(task:BuildPulseAiTask){
 const db=createAdminClient();if(!db)return false;
 const {data:b,error:budgetError}=await db.from("buildpulse_ai_budgets").select("daily_token_limit,daily_request_limit,enabled").eq("task",task).maybeSingle();
 if(budgetError||!b||b.enabled!==true)return false;
 const since=new Date();since.setUTCHours(0,0,0,0);const lower=since.toISOString(),upper=new Date().toISOString();
 const attempt=await db.from("buildpulse_ai_usage_events").select("id",{head:true,count:"exact"}).eq("task",task).gte("created_at",lower).lte("created_at",upper);
 if(attempt.error||!budgetCountPermits(b.daily_request_limit,attempt.count))return false;
 if(b.daily_token_limit===null)return true;
 const totals:unknown[]=[];let expected:number|null=null;const pageSize=500,maxRows=20000;
 for(let offset=0;offset<maxRows;offset+=pageSize){
  const page=await db.from("buildpulse_ai_usage_events").select("id,total_tokens",{count:"exact"}).eq("task",task).eq("status","success").gte("created_at",lower).lte("created_at",upper).order("id",{ascending:true}).range(offset,offset+pageSize-1);
  if(page.error||!page.data)return false;
  const count=safeNonnegativeInteger(page.count);
  if(count===null||count>maxRows||(expected!==null&&count!==expected))return false;
  expected=count;
  if(page.data.length!==Math.min(pageSize,Math.max(0,expected-offset)))return false;
  totals.push(...page.data.map(x=>x.total_tokens));
  if(!tokenBudgetPermits(b.daily_token_limit,totals))return false;
  if(totals.length===expected)return true;
 }
 return false;
}
async function recordSovraEngineering(task:BuildPulseAiTask,p:Provider,model:string,status:"success"|"failure",durationMs:number,attempt:number,usage?:Record<string,unknown>,error?:string,promptKey?:string,promptVersion?:number){const endpoint=env("SOVRA_ENGINEERING_ENDPOINT"),secret=env("SOVRA_LEARNING_INGEST_SECRET");if(!endpoint||!secret)return;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3500);try{await fetch(endpoint,{method:"POST",signal:controller.signal,headers:{"content-type":"application/json","x-sovra-learning-secret":secret},body:JSON.stringify({source_product:"BuildPulse AI",source_system:"tvk-group/buildpulse",task,provider:p,model,status,duration_ms:durationMs,attempt,usage:usage??{},prompt_key:promptKey??"",prompt_version:promptVersion??null,error_code:error?.slice(0,240)??"",metadata:{relationship:"SOVRA AI is the engineering and intelligence layer behind BuildPulse AI"}}),cache:"no-store"})}catch{}finally{clearTimeout(timer)}}
async function reserveAttempt(task:BuildPulseAiTask,p:Provider,r:BuildPulseAiRequest):Promise<string|null>{
 if(process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS!=="1"){
  if(task==="public_chat")throw new Error("public_chat_reservations_required");
  if(!(await budgetAllowed(task)))throw new Error("AI budget admission denied");
  return null;
 }
 const db=createAdminClient();if(!db)throw new Error("AI reservation ledger unavailable");
 const tokens=estimateReservationTokens(r.system,r.input,r.maxOutputTokens);
 const result=await db.rpc("bp_ai_reserve",{p_task:task,p_provider:p,p_tokens:tokens});
 const id=result.error?null:confirmedReservation(result.data,tokens);
 if(!id)throw new Error("AI reservation admission denied");
 return id;
}
async function recordUsage(task:BuildPulseAiTask,p:Provider,model:string,status:"success"|"failure",durationMs:number,attempt:number,usage?:Record<string,unknown>,error?:string,promptKey?:string,promptVersion?:number,reservationId?:string|null){
 const db=createAdminClient();if(!db)throw new Error("AI usage ledger unavailable");
 const u=normalizeProviderUsage(usage);
 if(reservationId){
  const result=await db.rpc("bp_ai_settle",{p_id:reservationId,p_model:model,p_status:status,p_input:u.input,p_output:u.output,p_total:u.total,p_duration:durationMs,p_attempt:attempt,p_error:error?.slice(0,240)??null,p_prompt_key:promptKey??null,p_prompt_version:promptVersion??null});
  if(result.error||!confirmedSettlement(result.data,reservationId))throw new Error("AI reservation settlement failed; provider request must not be repeated");
 }else{
  const {data:saved,error:writeError}=await db.from("buildpulse_ai_usage_events").insert({task,provider:p,model,status,input_tokens:u.input,output_tokens:u.output,total_tokens:u.total,duration_ms:durationMs,attempt,error_code:error?.slice(0,240)??null,prompt_key:promptKey??null,prompt_version:promptVersion??null}).select("id").maybeSingle();
  if(writeError||!saved)throw new Error("AI usage ledger write failed; provider request must not be repeated");
 }
 await recordSovraEngineering(task,p,model,status,durationMs,attempt,{input_tokens:u.input,output_tokens:u.output,total_tokens:u.total},error,promptKey,promptVersion);
}
async function callOpenAiLike(base:string,key:string|undefined,model:string,provider:string,r:BuildPulseAiRequest):Promise<BuildPulseAiResult>{
 const timeout=r.task==="public_chat"?boundedInteger(env("BUILDPULSE_PUBLIC_CHAT_TIMEOUT_MS"),20000,5000,30000):boundedInteger(env("BUILDPULSE_AI_TIMEOUT_MS"),30000,5000,120000);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{
  const res=await fetch(base+"/chat/completions",{method:"POST",signal:controller.signal,redirect:"error",cache:"no-store",headers:{"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify({model,messages:[{role:"system",content:r.system},...(r.chatMessages??[{role:"user",content:r.input}])],temperature:r.temperature??0.2,max_tokens:requestOutputLimit(r.maxOutputTokens)})});
  if(!res.ok){await res.body?.cancel().catch(()=>{});throw new Error("AI provider error "+res.status)}
  const result=parseProviderAnswer(await boundedProviderJson(res));
  return {provider,model,text:result.text,usage:result.usage};
 }finally{clearTimeout(timer)}
}
export async function runBuildPulseAi(r:BuildPulseAiRequest):Promise<BuildPulseAiResult>{
 if(r.task==="public_chat"){
  if(process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS!=="1"||process.env.BUILDPULSE_PUBLIC_CHAT_ENABLED!=="1")throw new Error("public_chat_disabled");
  const messages=cleanPublicChatMessages(r.chatMessages);r={...r,input:JSON.stringify(messages),chatMessages:messages,promptKey:undefined};
 }else if(r.chatMessages!==undefined)throw new Error("chat_history_not_allowed");
 let promptVersion:number|undefined; if(r.promptKey){const db=createAdminClient();if(!db)throw new Error("BuildPulse AI prompt registry unavailable");const {data:p,error}=await db.from("buildpulse_ai_prompt_versions").select("version,task,system_prompt,source_grounding_required").eq("prompt_key",r.promptKey).eq("status","active").maybeSingle();if(error||!p)throw new Error("BuildPulse AI active prompt unavailable for "+r.promptKey);if(p.task!==r.task)throw new Error("BuildPulse AI prompt task mismatch");r={...r,system:p.system_prompt};promptVersion=p.version}
 if(process.env.BUILDPULSE_AI_ATOMIC_RESERVATIONS!=="1"&&!(await budgetAllowed(r.task)))throw new Error("BuildPulse AI budget disabled or exhausted for task "+r.task);
 const selected=policyOrder(r.task),policy=taskPolicy(r.task);if(!selected.length)throw new Error("BuildPulse AI routing policy has no eligible provider for task "+r.task);
 console.info("buildpulse_ai_route",{task:r.task,privacy:policy.privacy,maxCost:policy.maxCost,maxLatency:policy.maxLatency,providers:selected});
 const errors:string[]=[];const retries=r.task==="public_chat"?0:boundedInteger(env("BUILDPULSE_AI_RETRIES"),1,0,2);
 for(const p of selected){
  const connection=configuredConnection(p);
  if(!connection)continue;
  for(let attempt=0;attempt<=retries;attempt++){
   const reservationId=await reserveAttempt(r.task,p,r);
   const started=Date.now();let out:BuildPulseAiResult|undefined;
   try{
    out=await callOpenAiLike(connection.base,connection.key,connection.model,p,r);
   }catch(e){
    const message=e instanceof Error?e.message:"failed";
    const code=/^AI provider error [1-5][0-9]{2}$/.test(message)?message:e instanceof Error&&e.name==="AbortError"?"provider_timeout":"provider_request_failed";
    const durationMs=Date.now()-started;errors.push(p+" attempt "+(attempt+1)+": "+code);
    console.warn("buildpulse_ai_failure",{task:r.task,provider:p,attempt:attempt+1,durationMs,error:code});
    await recordUsage(r.task,p,"unknown","failure",durationMs,attempt+1,undefined,code,r.promptKey,promptVersion,reservationId);
    continue;
   }
   if(out){
    const durationMs=Date.now()-started;
    // Ledger failure is not a provider failure: do not issue another billable request.
    await recordUsage(r.task,p,out.model,"success",durationMs,attempt+1,out.usage,undefined,r.promptKey,promptVersion,reservationId);
    console.info("buildpulse_ai_success",{task:r.task,provider:p,model:out.model,attempt:attempt+1,durationMs,usage:out.usage});return out;
   }
  }
 }

 throw new Error("No BuildPulse AI provider available"+(errors.length?": "+errors.join("; "):""))
}
export function getBuildPulseAiRoutingPolicy(task:BuildPulseAiTask){const policy=taskPolicy(task);return{task,...policy,providers:policyOrder(task).map(provider=>({provider,cost:providerCost(provider),latency:providerLatency(provider)}))}}
