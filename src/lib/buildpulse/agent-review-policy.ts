const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=/^[a-f0-9]{64}$/;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
export type AgentDecision={approvalId:string;revision:string;decision:"approve"|"reject"|"expire";notes:string};
export function parseAgentDecision(value:unknown):AgentDecision|null{
 if(!object(value)||typeof value.approvalId!=="string"||!uuid.test(value.approvalId)||typeof value.revision!=="string"||!hash.test(value.revision)||typeof value.notes!=="string"||value.notes.length>2000||value.notes.trim().length<2)return null;
 if(value.decision!=="approve"&&value.decision!=="reject"&&value.decision!=="expire")return null;
 return {approvalId:value.approvalId,revision:value.revision,decision:value.decision,notes:value.notes.trim()};
}
export function confirmedAgentDecision(receipt:unknown,input:AgentDecision):boolean{
 if(!object(receipt)||receipt.kind!=="decided"||receipt.approvalId!==input.approvalId||receipt.revision!==input.revision||receipt.executed!==false||typeof receipt.runId!=="string"||!uuid.test(receipt.runId))return false;
 const states={approve:["approved","approved"],reject:["rejected","rejected"],expire:["expired","cancelled"]};
 return receipt.state===states[input.decision][0]&&receipt.runState===states[input.decision][1];
}
export function validReviewDetail(value:unknown,id:string):boolean{
 if(!object(value)||value.kind!=="reviewable"||typeof value.revision!=="string"||!hash.test(value.revision)||!object(value.proposal))return false;
 const p=value.proposal;
 return p.approval_id===id&&typeof p.run_id==="string"&&uuid.test(p.run_id)&&p.approval_state==="pending"&&p.run_state==="awaiting_approval"&&typeof p.summary==="string"&&Array.isArray(p.proposed_actions)&&typeof p.requested_at==="string"&&Number.isFinite(Date.parse(p.requested_at));
}
export function staleAgentProposal(requestedAt:unknown,now=Date.now()):boolean{
 return typeof requestedAt==="string"&&Number.isFinite(Date.parse(requestedAt))&&Date.parse(requestedAt)<now-7*86400000;
}
