import {createHash} from "node:crypto";
import {articleSegments,type ArticleText} from "./article-translation-policy";
import {databaseInstant} from "./database-time-policy";
export function articleRevision(a:ArticleText,story:{verified_at?:unknown;corrected_at?:unknown;canonical_source_url?:unknown}){
 return createHash("sha256").update(JSON.stringify({version:1,segments:articleSegments(a),verifiedAt:story.verified_at??null,correctedAt:story.corrected_at??null,canonicalSource:story.canonical_source_url??null})).digest("hex");
}

export function releasedArticleMatchesSource(a:ArticleText&{generated_by?:unknown;evidence?:unknown;published_at?:unknown},story:{verified_at?:unknown;corrected_at?:unknown;canonical_source_url?:unknown}):boolean{
 if(story.corrected_at!==null&&story.corrected_at!==undefined){
  const corrected=databaseInstant(story.corrected_at),published=databaseInstant(a.published_at);
  if(corrected===null||published===null||corrected>published)return false;
 }
 if(a.generated_by!=="buildpulse-original-report-v2")return true;
 if(!Array.isArray(a.evidence))return false;
 const receipt=a.evidence.find(x=>x?.type==="editorial_release_v1");
 if(!receipt||!receipt.authorized_audit_id||receipt.verified_at!==story.verified_at||(receipt.corrected_at??null)!==(story.corrected_at??null)||receipt.canonical_source_url!==story.canonical_source_url)return false;
 try{return receipt.article_revision===articleRevision(a,story)}catch{return false}
}
