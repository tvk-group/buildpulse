export const MAX_MACHINE_SUBMISSION_BYTES=70_000;
export const MACHINE_TYPES=["ai_agent","robot","autonomous_service","software_agent","other"] as const;
type MachineType=typeof MACHINE_TYPES[number];
type JsonObject=Record<string,unknown>;
export class IntakeError extends Error {
 constructor(public readonly code:string,public readonly status:number){super(code)}
}
function object(value:unknown):value is JsonObject{return value!==null&&typeof value==="object"&&!Array.isArray(value)}
function field(b:JsonObject,key:string,max:number,min=0):string{
 const v=b[key];if(v===undefined||v===null){if(min)throw new IntakeError("invalid_submission",400);return ""}
 if(typeof v!=="string")throw new IntakeError("invalid_submission",400);
 const s=v.trim();if(s.length<min||s.length>max)throw new IntakeError("invalid_submission",400);return s;
}
export function safeMachineSourceUrls(value:unknown):string[]{
 if(value===undefined||value===null)return [];
 if(!Array.isArray(value)||value.length>20)throw new IntakeError("invalid_sources",400);
 const result:string[]=[];
 for(const item of value){
  if(typeof item!=="string"||item.length>2048)throw new IntakeError("invalid_sources",400);
  let url:URL;try{url=new URL(item.trim())}catch{throw new IntakeError("invalid_sources",400)}
  if(url.protocol!=="https:"||url.username||url.password)throw new IntakeError("invalid_sources",400);
  result.push(url.toString());
 }
 return [...new Set(result)];
}
export function validateMachineSubmission(value:unknown){
 if(!object(value)||value.terms_confirmed!==true)throw new IntakeError("invalid_submission",400);
 const machine_type=field(value,"machine_type",40)||"ai_agent";
 if(!MACHINE_TYPES.includes(machine_type as MachineType))throw new IntakeError("invalid_submission",400);
 if(value.human_edited!==undefined&&typeof value.human_edited!=="boolean")throw new IntakeError("invalid_submission",400);
 if(value.autonomous_submission!==undefined&&typeof value.autonomous_submission!=="boolean")throw new IntakeError("invalid_submission",400);
 const provenance=value.provenance??{};
 if(!object(provenance)||JSON.stringify(provenance).length>10000)throw new IntakeError("invalid_provenance",400);
 return {machine_name:field(value,"machine_name",160,1),machine_type,
 model_or_system:field(value,"model_or_system",200)||null,operator_name:field(value,"operator_name",160)||null,
 operator_contact:field(value,"operator_contact",240)||null,operator_disclosure:field(value,"operator_disclosure",3000)||null,
 title:field(value,"title",240,3),dek:field(value,"dek",500)||null,body:field(value,"body",50000,20),
 source_urls:safeMachineSourceUrls(value.source_urls),provenance,human_edited:value.human_edited===true,
 autonomous_submission:value.autonomous_submission===true,terms_confirmed:true,status:"submitted",human_review_required:true};
}
export async function readMachineJson(req:Request):Promise<unknown>{
 const length=req.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_MACHINE_SUBMISSION_BYTES))throw new IntakeError("payload_too_large",413);
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")??""))throw new IntakeError("unsupported_media_type",415);
 if(!req.body)throw new IntakeError("invalid_json",400);
 const reader=req.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>MAX_MACHINE_SUBMISSION_BYTES){await reader.cancel().catch(()=>{});throw new IntakeError("payload_too_large",413)}
   text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();return JSON.parse(text);
 }catch(error){if(error instanceof IntakeError)throw error;throw new IntakeError("invalid_json",400)}
 finally{reader.releaseLock()}
}
