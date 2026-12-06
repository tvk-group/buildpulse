import {createHash} from "node:crypto";
import {articleSegments,type ArticleText} from "@/lib/buildpulse/article-translation-policy";
export function articleRevision(a:ArticleText,story:{verified_at?:unknown;corrected_at?:unknown;canonical_source_url?:unknown}){
 return createHash("sha256").update(JSON.stringify({version:1,segments:articleSegments(a),verifiedAt:story.verified_at??null,correctedAt:story.corrected_at??null,canonicalSource:story.canonical_source_url??null})).digest("hex");
}
