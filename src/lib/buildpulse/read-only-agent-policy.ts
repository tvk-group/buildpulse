export type ReadOnlyAgentAction = "health_check" | "check_routes" | "inspect_source_health" | "summarize" | "detect_duplicate" | "inspect_media_metadata";
const plans = {
 "platform-ops": "health_check",
 "publication-health": "check_routes",
 "source-freshness": "inspect_source_health",
 "social-ops": "summarize",
 "news-dedupe": "detect_duplicate",
 "story-media-rights": "inspect_media_metadata",
} as const;
type AgentPolicy={code:string;enabled:boolean;autonomy_level:string;allowed_actions?:unknown;blocked_actions?:unknown};
export function selectReadOnlyAgentAction(agent:AgentPolicy):ReadOnlyAgentAction|null {
 if(agent.enabled!==true||agent.autonomy_level!=="execute_low_risk"||!Object.prototype.hasOwnProperty.call(plans,agent.code))return null;
 const action=plans[agent.code as keyof typeof plans];
 if(!Array.isArray(agent.allowed_actions)||!Array.isArray(agent.blocked_actions))return null;
 if(!agent.allowed_actions.includes(action)||agent.blocked_actions.includes(action))return null;
 return action;
}
export type EvidenceCounts = Record<string,number>;
export function confirmedCount(result:{count:number|null;error:unknown}):number {
 if(result.error||!Number.isSafeInteger(result.count)||Number(result.count)<0)throw new Error("Agent evidence count unavailable");
 return result.count as number;
}
export function summarizeReadOnlyEvidence(action:ReadOnlyAgentAction, counts:EvidenceCounts):string {
 const fields=Object.entries(counts);
 if(!fields.length||fields.some(([key,value])=>!/^[_a-z0-9]+$/.test(key)||!Number.isSafeInteger(value)||value<0))throw new Error("Invalid agent evidence");
 return action+" completed (database observations only): "+fields.map(([k,v])=>k+"="+v).join(", ")+". No external availability, publication, remediation or financial action is asserted.";
}

export const READ_ONLY_AGENT_ACTIONS:readonly ReadOnlyAgentAction[]=["health_check","check_routes","inspect_source_health","summarize","detect_duplicate","inspect_media_metadata"];
export function readOnlyAgentAction(value:unknown):ReadOnlyAgentAction|null {
 return typeof value==="string"&&(READ_ONLY_AGENT_ACTIONS as readonly string[]).includes(value)?value as ReadOnlyAgentAction:null;
}
export function exactMetricCounts(value:unknown,keys:readonly string[]):EvidenceCounts{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Agent evidence unavailable");
 const row=value as Record<string,unknown>;
 return Object.fromEntries(keys.map(key=>{
  const v=row[key];if(typeof v!=="number"||!Number.isSafeInteger(v)||v<0)throw new Error("Agent evidence unavailable");
  return [key,v];
 }));
}
