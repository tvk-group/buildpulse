export type NewsBrief={id:string;title:string;summary:string|null};
export type PublishedCard={headline:string;dek:string|null;imageUrl:string|null};
export type TranslationCard={title:string;summary:string|null;release_mode:"automated_machine_translation"|"human_reviewed"};
export function newsCardPresentation(brief:NewsBrief,article:PublishedCard|null,translation:TranslationCard|null,locale:string|null){
 const full=article!==null;
 const localized=full&&translation!==null;
 return {title:localized?translation.title:article?.headline??brief.title,
 summary:localized?translation.summary:article?article.dek:brief.summary,
 imageUrl:article?.imageUrl??null,fullArticleReady:full,localized,
 requestedLocale:locale,localizationState:localized?"approved":null,
 releaseMode:localized?translation.release_mode:null};
}
export function internalStoryHref(id:string,locale?:string|null){
 const url="/story/"+encodeURIComponent(id);
 return locale?url+"?lang="+encodeURIComponent(locale):url;
}
