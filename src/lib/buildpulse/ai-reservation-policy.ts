export type TokenUsage={input:number|null;output:number|null;total:number|null};
function validCount(value:unknown):number|null{
 if(typeof value==="string"&&!/^\d+$/.test(value))return null;
 if(typeof value!=="number"&&typeof value!=="string")return null;
 const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;
}
export function normalizeProviderUsage(usage:unknown):TokenUsage{
 if(!usage||typeof usage!=="object"||Array.isArray(usage))return {input:null,output:null,total:null};
 const u=usage as Record<string,unknown>;
 const input=validCount(u.prompt_tokens??u.input_tokens),output=validCount(u.completion_tokens??u.output_tokens);
 const total=validCount(u.total_tokens);
 // Missing, inconsistent or untrusted usage is not a zero-token receipt.
 if(total===null||total<(input??0)+(output??0))return {input,output,total:null};
 return {input,output,total};
}
export function requestOutputLimit(value:unknown):number{
 return typeof value==="number"&&Number.isFinite(value)?Math.max(64,Math.min(4096,Math.floor(value))):1200;
}
export function estimateReservationTokens(system:string,input:string,maxOutput:unknown):number{
 // Conservative byte-based allowance + message framing. This is not a
 // provider-specific tokenizer or a guaranteed upper bound on billed usage.
 const bytes=new TextEncoder().encode(system).length+new TextEncoder().encode(input).length;
 if(bytes>200000)throw new Error("ai_request_too_large");
 return bytes+1024+requestOutputLimit(maxOutput);
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function confirmedReservation(value:unknown,tokens:number):string|null{
 if(!value||typeof value!=="object")return null;
 const r=value as Record<string,unknown>;
 return r.kind==="reserved"&&typeof r.id==="string"&&uuid.test(r.id)&&r.reserved_tokens===tokens?r.id:null;
}
export function confirmedSettlement(value:unknown,id:string):boolean{
 if(!value||typeof value!=="object")return false;
 const r=value as Record<string,unknown>;
 return (r.kind==="settled"||r.kind==="already_settled")&&r.id===id&&typeof r.usage_event_id==="string"&&uuid.test(r.usage_event_id)&&validCount(r.charged_tokens)!==null;
}
