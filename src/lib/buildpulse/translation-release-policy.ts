import type {Segment} from "./article-translation-policy";

// Conservative numeric-token comparison: changes or unsupported numeral forms
// require human review, rather than guessing whether a conversion is equivalent.
function numbers(value:string):string[]|null{
 const normal=value.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[०-९]/g,c=>String(c.charCodeAt(0)-0x966)).replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10)).replace(/[−－]/g,"-").replace(/＋/g,"+").replace(/[％٪]/g,"%").replace(/￥/g,"¥").replace(/＄/g,"$").replace(/￡/g,"£");
 if([...normal.matchAll(/\p{Nd}/gu)].some(m=>!/[0-9]/.test(m[0])))return null;
 const tokens=normal.match(/(?:\p{Sc}[\t \u00a0\u202f]*)?[+-]?[0-9]+(?:[.,:/-][0-9]+)*(?:[\t \u00a0\u202f]*(?:[%‰‱]|\p{Sc}))?/gu)??[];
 return tokens.map(t=>t.replace(/[\t \u00a0\u202f]/g,"")).sort();
}
export function literalNumbersPreserved(source:Segment[],translated:Segment[]):boolean{
 return source.length===translated.length&&source.every((s,i)=>{
  if(s.id!==translated[i]?.id)return false;
  const before=numbers(s.text),after=numbers(translated[i].text);
  return before!==null&&after!==null&&JSON.stringify(before)===JSON.stringify(after);
 });
}
export function translationReviewPassed(expected:Segment[],response:unknown):boolean{
 if(!response||typeof response!=="object"||Array.isArray(response))return false;
 const result=response as Record<string,unknown>;
 if(result.verdict!=="pass"||!Array.isArray(result.segments)||result.segments.length!==expected.length)return false;
 const rows=result.segments;
 return expected.every((s,i)=>{
  const row=rows[i];
  return row&&row.id===s.id&&row.faithful===true&&row.complete===true&&row.correct_language===true&&row.no_added_claims===true;
 });
}
export function automaticTranslationReleaseAllowed(input:{enabled:boolean;allBatchesPassed:boolean;literalNumbersPreserved:boolean;revisionUnchanged:boolean;priorDecision:boolean}):boolean{
 return input.enabled===true&&input.allBatchesPassed===true&&input.literalNumbersPreserved===true&&input.revisionUnchanged===true&&input.priorDecision===false;
}
