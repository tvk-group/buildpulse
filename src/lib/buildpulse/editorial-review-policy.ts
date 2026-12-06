export type EditorialReviewRequest={id:string;revision:string;decision:"publish"|"approve"|"reject";notes:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const revision=/^[a-f0-9]{64}$/;
export function validateEditorialReview(value:unknown,kind:"article"|"translation"):EditorialReviewRequest|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const b=value as Record<string,unknown>;
 const id=kind==="article"?b.articleId:b.versionId;
 if(typeof id!=="string"||!uuid.test(id)||typeof b.revision!=="string"||!revision.test(b.revision)||typeof b.notes!=="string")return null;
 const notes=b.notes.trim();
 if(notes.length<2||notes.length>2000||b.notes.length>2000)return null;
 if(kind==="article"&&b.decision!=="publish")return null;
 if(kind==="translation"&&b.decision!=="approve"&&b.decision!=="reject")return null;
 return {id,revision:b.revision,decision:b.decision as EditorialReviewRequest["decision"],notes};
}
export function reviewResponseConfirmed(value:unknown,expected:EditorialReviewRequest,kind:"article"|"translation"):boolean{
 if(!value||typeof value!=="object")return false;
 const b=value as Record<string,unknown>;
 if(b.ok!==true)return false;
 if(kind==="article")return b.id===expected.id&&b.revision===expected.revision&&typeof b.publishedAt==="string"&&Number.isFinite(Date.parse(b.publishedAt));
 return b.versionId===expected.id&&b.revision===expected.revision&&b.state===(expected.decision==="approve"?"approved":"rejected");
}
