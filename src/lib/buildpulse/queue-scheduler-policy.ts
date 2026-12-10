import {createHash,timingSafeEqual} from 'node:crypto';

export function authorizeQueueCron(raw:unknown,header:unknown):boolean{
 if(typeof raw!=='string'||typeof header!=='string'||header.length>4096)return false;
 const secret=raw.trim();
 if(secret.length<16||secret.length>4089||!/^[\x21-\x7e]+$/.test(secret))return false;
 const a=createHash('sha256').update('Bearer '+secret).digest();
 const b=createHash('sha256').update(header).digest();
 return timingSafeEqual(a,b);
}
export function queueMode(params:URLSearchParams):'scan'|'work'|null{
 const values=params.getAll('mode');
 if(!values.length)return 'work';
 return values.length===1&&(values[0]==='scan'||values[0]==='work')?values[0]:null;
}
export type QueueScanReceipt={scanned:number;enqueued:number;cycle_complete:boolean};
// The receipt is from the bounded SQL scan contract, not proof of execution or parity.
export function queueScanReceipt(value:unknown,limit:number,perStory:number):QueueScanReceipt|null{
 if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(perStory)||perStory<1||!Number.isSafeInteger(limit*perStory))return null;
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>;
 const {scanned,enqueued,cycle_complete}=row;
 if(typeof scanned!=='number'||!Number.isSafeInteger(scanned)||scanned<0||scanned>limit||typeof enqueued!=='number'||!Number.isSafeInteger(enqueued)||enqueued<0||enqueued>scanned*perStory||typeof cycle_complete!=='boolean'||cycle_complete!==(scanned===0))return null;
 return {scanned,enqueued,cycle_complete};
}
