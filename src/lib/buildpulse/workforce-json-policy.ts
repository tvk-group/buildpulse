import {BodyReadError,readBoundedUtf8} from "./bounded-body-policy";
export const WORKFORCE_JSON_LIMIT=16384;
export const WORKFORCE_JSON_TIMEOUT_MS=5000;
type Failure={ok:false;status:400|408|413|415;error:"invalid_request"|"request_timeout"|"request_too_large"|"unsupported_media_type"};
const fail=(status:Failure["status"],error:Failure["error"]):Failure=>({ok:false,status,error});
// Apply after authorization and feature checks; never echo request contents.
export async function readWorkforceJson(req:Request,timeoutMs=WORKFORCE_JSON_TIMEOUT_MS):Promise<{ok:true;value:Record<string,unknown>}|Failure>{
 const type=(req.headers.get("content-type")??"").split(";",1)[0].trim().toLowerCase();
 if(type!=="application/json")return fail(415,"unsupported_media_type");
 const encoding=(req.headers.get("content-encoding")??"identity").trim().toLowerCase();
 if(encoding!=="identity")return fail(415,"unsupported_media_type");
 const length=req.headers.get("content-length");
 if(length!==null){
  if(!/^\d+$/.test(length))return fail(400,"invalid_request");
  if(!Number.isSafeInteger(Number(length))||Number(length)>WORKFORCE_JSON_LIMIT)return fail(413,"request_too_large");
 }
 if(!req.body)return fail(400,"invalid_request");
 try{
  const value:unknown=JSON.parse(await readBoundedUtf8(req.body,WORKFORCE_JSON_LIMIT,timeoutMs,req.signal));
  if(!value||typeof value!=="object"||Array.isArray(value))return fail(400,"invalid_request");
  return {ok:true,value:value as Record<string,unknown>};
 }catch(error){
  if(error instanceof BodyReadError){
   if(error.code==="body_too_large")return fail(413,"request_too_large");
   if(error.code==="body_timeout"||error.code==="body_aborted")return fail(408,"request_timeout");
  }
  return fail(400,"invalid_request");
 }
}
