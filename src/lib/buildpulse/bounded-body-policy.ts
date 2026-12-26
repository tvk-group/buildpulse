export class BodyReadError extends Error {
 constructor(public readonly code:"body_too_large"|"body_timeout"|"body_aborted"|"body_invalid"){super(code)}
}
// Do not await cancellation: a non-cooperative stream may never settle cancel().
export async function readBoundedUtf8(body:ReadableStream<Uint8Array>,maxBytes:number,timeoutMs:number,signal?:AbortSignal):Promise<string>{
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)throw new BodyReadError("body_invalid");
 if(signal?.aborted)throw new BodyReadError("body_aborted");
 const reader=body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let timer:ReturnType<typeof setTimeout>|undefined;
 let onAbort:(()=>void)|undefined;
 let completed=false,stopped=false;
 const end=performance.now()+timeoutMs;
 const deadline=new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>reject(new BodyReadError("body_timeout")),timeoutMs);
  if(signal){onAbort=()=>reject(new BodyReadError("body_aborted"));signal.addEventListener("abort",onAbort,{once:true});if(signal.aborted)onAbort()}
 });
 async function readAll(){
  let bytes=0,text="",chunks=0;
  while(!stopped){
   if(signal?.aborted)throw new BodyReadError("body_aborted");
   if(performance.now()>=end)throw new BodyReadError("body_timeout");
   const {done,value}=await reader.read();
   if(stopped)break;
   if(done)return text+decoder.decode();
   bytes+=value.byteLength;
   if(bytes>maxBytes)throw new BodyReadError("body_too_large");
   if(++chunks>65536)throw new BodyReadError("body_invalid");
   text+=decoder.decode(value,{stream:true});
  }
  throw new BodyReadError("body_aborted");
 }
 try{const text=await Promise.race([readAll(),deadline]);completed=true;return text}
 catch(error){if(error instanceof BodyReadError)throw error;throw new BodyReadError("body_invalid")}
 finally{
  stopped=true;
  if(timer!==undefined)clearTimeout(timer);
  if(onAbort)signal?.removeEventListener("abort",onAbort);
  if(!completed)void reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
}
