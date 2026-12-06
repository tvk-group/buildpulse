import type {Segment} from "./article-translation-policy";

// Conservative literal-number comparison: a mismatch routes to human review,
// rather than guessing whether a locale-specific number conversion is equivalent.
function numbers(value:string):string[]{
 const normal=value.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[०-९]/g,c=>String(c.charCodeAt(0)-0x966)).replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10));
 return (normal.match(/[0-9]+(?:[.,:/-][0-9]+)*/g)??[]).sort();
}
export function literalNumbersPreserved(source:Segment[],translated:Segment[]):boolean{
 return source.length===translated.length&&source.every((s,i)=>s.id===translated[i]?.id&&JSON.stringify(numbers(s.text))===JSON.stringify(numbers(translated[i].text)));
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
