export type PublicChatMessage={role:"user"|"assistant";content:string};
export const PUBLIC_CHAT_LIMITS={maxHistoryMessages:16,maxInputCharacters:12000,maxHistoryBytes:48000,maxRequestBytes:65536,maxOutputTokens:2048} as const;
type ChatLearning={enabled:true;visitorId:string;locale:string;voiceLocale:string;accent:string};
export class ChatRequestError extends Error{
 constructor(public readonly code:string,public readonly status:number){super(code)}
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function cleanPublicChatMessages(value:unknown):PublicChatMessage[]{
 if(!Array.isArray(value)||!value.length||value.length>PUBLIC_CHAT_LIMITS.maxHistoryMessages)throw new ChatRequestError("invalid_messages",400);
 const messages:PublicChatMessage[]=[];
 let bytes=0;
 for(const row of value){
  if(!object(row)||(row.role!=="user"&&row.role!=="assistant")||typeof row.content!=="string")throw new ChatRequestError("invalid_messages",400);
  const text=row.content.trim();
  if(!text||text.length>PUBLIC_CHAT_LIMITS.maxInputCharacters)throw new ChatRequestError("invalid_message_content",400);
  bytes+=new TextEncoder().encode(text).byteLength;
  if(bytes>PUBLIC_CHAT_LIMITS.maxHistoryBytes)throw new ChatRequestError("history_too_large",413);
  messages.push({role:row.role,content:text});
 }
 if(messages.at(-1)?.role!=="user")throw new ChatRequestError("last_message_must_be_user",400);
 return messages;
}
function optIn(value:unknown):ChatLearning|null{
 if(!object(value)||value.enabled!==true||typeof value.visitorId!=="string"||!/^[A-Za-z0-9_-]{16,160}$/.test(value.visitorId))return null;
 const field=(v:unknown,max:number)=>typeof v==="string"?v.slice(0,max):"";
 return {enabled:true,visitorId:value.visitorId,locale:field(value.locale,20),voiceLocale:field(value.voiceLocale,20),accent:field(value.accent,80)};
}
export function parsePublicChatRequest(value:unknown){
 if(!object(value))throw new ChatRequestError("invalid_request",400);
 const messages=cleanPublicChatMessages(value.messages);
 const maxOutputTokens=typeof value.maxTokens==="number"&&Number.isFinite(value.maxTokens)?Math.max(64,Math.min(PUBLIC_CHAT_LIMITS.maxOutputTokens,Math.floor(value.maxTokens))):PUBLIC_CHAT_LIMITS.maxOutputTokens;
 return {messages,maxOutputTokens,learning:optIn(value.learning)};
}
export async function readPublicChatRequest(req:Request){
 const length=req.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>PUBLIC_CHAT_LIMITS.maxRequestBytes))throw new ChatRequestError("request_too_large",413);
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")??""))throw new ChatRequestError("unsupported_media_type",415);
 if(!req.body)throw new ChatRequestError("invalid_json",400);
 const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let bytes=0,text="";
 try{
  while(true){const chunk=await reader.read();if(chunk.done)break;
   bytes+=chunk.value.byteLength;
   if(bytes>PUBLIC_CHAT_LIMITS.maxRequestBytes){await reader.cancel().catch(()=>{});throw new ChatRequestError("request_too_large",413)}
   text+=decoder.decode(chunk.value,{stream:true});
  }
  text+=decoder.decode();return parsePublicChatRequest(JSON.parse(text));
 }catch(e){if(e instanceof ChatRequestError)throw e;throw new ChatRequestError("invalid_json",400)}
 finally{reader.releaseLock()}
}
