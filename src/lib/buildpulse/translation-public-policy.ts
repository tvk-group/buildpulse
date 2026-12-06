type Obj=Record<string,unknown>;
const object=(v:unknown):v is Obj=>!!v&&typeof v==="object"&&!Array.isArray(v);
export type PublicFullTranslation={title:string;summary:string|null;body_text:string;key_facts:string[];why_it_matters:string|null;context:string|null;release_mode:"automated_machine_translation"|"human_reviewed"};
export function approvedFullTranslation(row:unknown,expected:{storyId:string;articleId:string;locale:string;revision:string}):PublicFullTranslation|null{
 if(!object(row)||row.story_id!==expected.storyId||row.article_id!==expected.articleId||row.locale!==expected.locale||row.article_revision!==expected.revision||row.release_state!=="approved"||!["automated_machine_translation","human_reviewed"].includes(String(row.release_mode))||typeof row.reviewed_at!=="string"||!Number.isFinite(Date.parse(row.reviewed_at))||!object(row.payload))return null;
 const p=row.payload,meta=p.provenance;
 if(!object(meta)||meta.coverage!=="full_article_v1"||meta.article_revision!==expected.revision||meta.article_id!==expected.articleId||typeof p.title!=="string"||!p.title.trim()||typeof p.body_text!=="string"||!p.body_text.trim()||!Array.isArray(meta.key_facts)||meta.key_facts.some(x=>typeof x!=="string"||!x.trim()))return null;
 const nullableText=(v:unknown)=>v===null||typeof v==="string";
 if(!nullableText(p.summary)||!nullableText(meta.why_it_matters)||!nullableText(meta.context))return null;
 if(row.release_mode==="automated_machine_translation"&&(meta.automatic_review_passed!==true||meta.release_mode!=="automated_machine_translation"))return null;
 return {title:p.title,summary:p.summary as string|null,body_text:p.body_text,key_facts:meta.key_facts as string[],why_it_matters:meta.why_it_matters as string|null,context:meta.context as string|null,release_mode:row.release_mode as PublicFullTranslation["release_mode"]};
}
