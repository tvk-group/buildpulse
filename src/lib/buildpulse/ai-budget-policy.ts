export function safeNonnegativeInteger(value:unknown):number|null{
 if(typeof value!=="number"&&typeof value!=="string")return null;
 if(typeof value==="string"&&!/^\d+$/.test(value))return null;
 const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;
}
export function boundedInteger(value:unknown,fallback:number,min:number,max:number):number{
 const n=safeNonnegativeInteger(value);return n===null?fallback:Math.min(max,Math.max(min,n));
}
export function budgetCountPermits(limit:unknown,count:unknown):boolean{
 const n=safeNonnegativeInteger(count);if(n===null)return false;
 if(limit===null)return true;
 const max=safeNonnegativeInteger(limit);return max!==null&&n<max;
}
export function tokenBudgetPermits(limit:unknown,totals:unknown[]):boolean{
 if(limit===null)return true;
 const max=safeNonnegativeInteger(limit);if(max===null||max===0)return false;
 let sum=0;
 for(const v of totals){const n=safeNonnegativeInteger(v);if(n===null||!Number.isSafeInteger(sum+n))return false;sum+=n;if(sum>=max)return false}
 return true;
}
export function effectiveAiPrivacy(task:string,configured:"local_only"|"private_preferred"|"standard"){
 return task==="finance_reconcile"?"local_only":configured;
}
