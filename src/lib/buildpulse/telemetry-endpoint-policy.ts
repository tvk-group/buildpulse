// Operator-configured telemetry destination. Credentials never traverse HTTP or redirects.
export function telemetryEndpoint(raw:unknown,secret:unknown):{url:string;secret:string}|null{
 if(typeof raw!=="string"||!raw||raw!==raw.trim()||/[\x00-\x20\x7f\\]/.test(raw)||typeof secret!=="string"||!secret.trim()||secret.length>4096||/[^\x21-\x7e]/.test(secret))return null;
 try{
  const url=new URL(raw);
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.port==="0")return null;
  return {url:url.toString(),secret};
 }catch{return null}
}
// Optional telemetry must not affect request success. No response body is consumed.
export async function postOptionalTelemetry(endpoint:unknown,secret:unknown,payload:unknown,send:typeof fetch=fetch,timeoutMs=3500):Promise<void>{
 const config=telemetryEndpoint(endpoint,secret);if(!config)return;
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000)return;
 const controller=new AbortController();
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error("telemetry_timeout"))},timeoutMs)});
  const response=await Promise.race([send(config.url,{method:"POST",redirect:"error",signal:controller.signal,cache:"no-store",headers:{"content-type":"application/json","x-sovra-learning-secret":config.secret},body:JSON.stringify(payload)}),deadline]);
  void response.body?.cancel().catch(()=>{});
 }catch{/* Optional telemetry never controls inference success. */}
 finally{if(timer!==undefined)clearTimeout(timer)}
}
