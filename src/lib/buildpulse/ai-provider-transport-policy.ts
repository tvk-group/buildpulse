export type AiProviderName="local"|"nvidia"|"openai";
export type ProviderConnection={base:string;key?:string;model:string};
function localHostAllowed(host:string,approvedHosts:string|undefined){
 if(["localhost","127.0.0.1","[::1]"].includes(host))return true;
 const approved=new Set((approvedHosts??"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean));
 return approved.has(host);
}
function privateIpv4(host:string){
 if(!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host))return false;
 const [a,b,...rest]=host.split(".").map(Number);
 if([a,b,...rest].some(x=>x>255))return false;
 return a===10||a===127||a===172&&b>=16&&b<=31||a===192&&b===168;
}
export function validateProviderConnection(provider:AiProviderName,connection:{base?:string;key?:string;model?:string},localApprovedHosts?:string):ProviderConnection|null{
 if(!connection.base||!connection.model?.trim()||connection.model.length>240||/[\x00-\x1f\x7f]/.test(connection.model))return null;
 if(provider!=="local"&&!connection.key?.trim())return null;
 if(connection.key&&/[\r\n]/.test(connection.key))return null;
 let url:URL;
 try{url=new URL(connection.base)}catch{return null}
 if(url.username||url.password||url.search||url.hash||url.port==="0"||url.pathname.includes("\\")||!["http:","https:"].includes(url.protocol))return null;
 if(provider==="local"){
  if(!localHostAllowed(url.hostname,localApprovedHosts))return null;
  if(url.protocol==="http:"&&!["localhost","127.0.0.1","[::1]"].includes(url.hostname)&&!privateIpv4(url.hostname))return null;
 }else if(url.protocol!=="https:")return null;
 return {base:url.origin+url.pathname.replace(/\/+$/,""),key:connection.key?.trim()||undefined,model:connection.model.trim()};
}
export const MAX_AI_RESPONSE_BYTES=2_000_000;
export async function boundedProviderJson(response:Response,limit=MAX_AI_RESPONSE_BYTES):Promise<unknown>{
 const advertised=response.headers.get("content-length");
 if(advertised!==null&&(!/^\d+$/.test(advertised)||Number(advertised)>limit))throw Error("provider_response_too_large");
 if(!response.body)throw Error("provider_empty_response");
 const reader=response.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:true});
 let total=0,text="";
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>limit){await reader.cancel().catch(()=>{});throw Error("provider_response_too_large")}
   text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();return JSON.parse(text);
 }finally{reader.releaseLock()}
}
export function parseProviderAnswer(value:unknown):{text:string;usage?:Record<string,unknown>}{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("provider_response_invalid");
 const v=value as Record<string,unknown>;
 if(!Array.isArray(v.choices)||!v.choices.length)throw Error("provider_response_invalid");
 const choice=v.choices[0];
 if(!choice||typeof choice!=="object"||choice.finish_reason==="length"||choice.finish_reason==="content_filter")throw Error("provider_output_incomplete");
 const text=choice.message?.content;
 if(typeof text!=="string"||!text.trim())throw Error("provider_empty_response");
 return {text,usage:v.usage&&typeof v.usage==="object"&&!Array.isArray(v.usage)?v.usage as Record<string,unknown>:undefined};
}
