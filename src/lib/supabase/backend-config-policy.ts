export type BackendSelection={publicProvider?:string;serverProvider?:string;publicUrl?:string;serverUrl?:string;publishableKey?:string;anonKey?:string;secretKey?:string;serviceRoleKey?:string};
export type PublicBackendConfig={url:string;key:string;configured:boolean};
const blank=():PublicBackendConfig=>({url:"",key:"",configured:false});
function origin(value?:string):string|null{
 if(!value?.trim())return null;
 try{const u=new URL(value.trim());return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==="/"?u.origin:null}catch{return null}
}
function jwtRole(value:string):unknown{
 try{const p=value.split(".");if(p.length!==3||p.some(x=>!x||!/^[A-Za-z0-9_-]+$/.test(x)))return null;const b=p[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(b.padEnd(Math.ceil(b.length/4)*4,"=")))?.role}catch{return null}
}
// A legacy JWT role check only rejects obvious wrong-key classes. The provider verifies its signature.
function publicKey(value:string){return /^sb_publishable_[A-Za-z0-9_-]+$/.test(value)||jwtRole(value)==="anon"}
function privilegedKey(value:string){return /^sb_secret_[A-Za-z0-9_-]+$/.test(value)||jwtRole(value)==="service_role"}
function compatible(value?:string){return value===undefined||value.trim().toLowerCase()==="supabase"}
export function resolvePublicBackend(input:BackendSelection):PublicBackendConfig{
 if(!compatible(input.publicProvider)||!compatible(input.serverProvider))return blank();
 const url=origin(input.publicUrl),key=input.publishableKey?.trim()||input.anonKey?.trim()||"";
 if(!url||!publicKey(key))return blank();
 return {url,key,configured:true};
}
export function resolvePrivilegedBackend(input:BackendSelection):{url:string;key:string}|null{
 if(!compatible(input.publicProvider)||!compatible(input.serverProvider))return null;
 const server=origin(input.serverUrl),pub=origin(input.publicUrl);
 if(input.serverUrl?.trim()&&!server||input.publicUrl?.trim()&&!pub||server&&pub&&server!==pub)return null;
 const url=server??pub;
 const key=input.secretKey?.trim()||input.serviceRoleKey?.trim()||"";
 if(!url||!privilegedKey(key))return null;
 return {url,key};
}
