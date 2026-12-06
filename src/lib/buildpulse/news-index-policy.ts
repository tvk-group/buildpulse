export type NewsIndexEntry={id:string;title:string;language:string;publishedAt:string;url:string};
const supported=new Set(["en","de","fr","tr","es","it","pt","ru","pl","nl","sv","no","fi","da","ro","hu","cs","el","bg","uk","zh","ja","ko","ar","hi"]);
export function validNewsIndexEntry(value:NewsIndexEntry,now=Date.now()):boolean{
 if(!value||typeof value.id!=="string"||!value.id||typeof value.title!=="string"||!value.title.trim()||!supported.has(value.language))return false;
 const published=Date.parse(value.publishedAt);
 if(!Number.isFinite(published)||published>now||published<now-48*60*60*1000)return false;
 try{const u=new URL(value.url);return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash}catch{return false}
}
export function xmlText(value:string){return value.replace(/[<>&'"]/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;",'"':"&quot;"}[c]!)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"")}
export function newsIndexEntries(rows:NewsIndexEntry[],now=Date.now()){
 const seen=new Set<string>();
 return rows.filter(row=>{if(!validNewsIndexEntry(row,now)||seen.has(row.url))return false;seen.add(row.url);return true}).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.url.localeCompare(b.url)).slice(0,1000);
}
