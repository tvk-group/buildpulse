// XML 1.0 Char production. Iterate code points so valid supplementary characters
// survive, while isolated surrogates, NUL and forbidden controls are removed.
export function escapeFeedXml(value:string):string{
 const clean=Array.from(value).filter(c=>{const n=c.codePointAt(0)!;return n===9||n===10||n===13||(n>=0x20&&n<=0xd7ff)||(n>=0xe000&&n<=0xfffd)||(n>=0x10000&&n<=0x10ffff)}).join("");
 return clean.replace(/[<>&'"]/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;",'"':"&quot;"}[c]!));
}
export function publicFeedSourceUrl(value:unknown):string|null{
 if(typeof value!=="string"||value!==value.trim()||/[\u0000-\u0020\u007f]/.test(value)||!/^https?:\/\//i.test(value))return null;
 try{const u=new URL(value);return (u.protocol==="https:"||u.protocol==="http:")&&!u.username&&!u.password?u.toString():null}catch{return null}
}
export function feedPublicationDate(value:unknown,now=Date.now()):string|null{
 if(typeof value!=="string"||!Number.isFinite(now))return null;
 const timestamp=Date.parse(value);
 return Number.isFinite(timestamp)&&timestamp<=now?new Date(timestamp).toUTCString():null;
}
