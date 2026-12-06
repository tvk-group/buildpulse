export type CorrectionSource={verification_state?:unknown;publication_state?:unknown;verified_at?:unknown;corrected_at?:unknown};
export type ExistingArticle={generation_state?:unknown;generated_by?:unknown;published_at?:unknown;reviewed_at?:unknown;updated_at?:unknown};
function instant(value:unknown):number|null{
 if(typeof value!=="string"||!value.trim())return null;
 const n=Date.parse(value);return Number.isFinite(n)?n:null;
}
export function sourceVerifiedAfterCorrection(story:CorrectionSource):boolean{
 if(story.verification_state!=="verified"||!["active","corrected"].includes(String(story.publication_state)))return false;
 const verified=instant(story.verified_at);if(verified===null)return false;
 if(story.corrected_at===null||story.corrected_at===undefined)return story.publication_state!=="corrected";
 const corrected=instant(story.corrected_at);return corrected!==null&&verified>=corrected;
}
export function reportDraftDisposition(story:CorrectionSource,article:ExistingArticle|null,historyEnabled:boolean):"new"|"legacy_draft"|"corrected_revision"|"blocked"{
 if(!sourceVerifiedAfterCorrection(story))return "blocked";
 if(!article)return "new";
 if(article.generation_state==="draft"&&article.generated_by==="buildpulse-story-enrichment-v1"&&!article.reviewed_at&&!article.published_at)return "legacy_draft";
 const corrected=instant(story.corrected_at),published=instant(article.published_at);
 if(historyEnabled&&article.generation_state==="published"&&corrected!==null&&published!==null&&corrected>published&&instant(article.updated_at)!==null)return "corrected_revision";
 return "blocked";
}
