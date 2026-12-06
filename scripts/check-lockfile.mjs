import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const canonical=v=>JSON.stringify(Object.entries(v??{}).sort(([a],[b])=>a.localeCompare(b)));
const integrity=v=>typeof v==='string'&&/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(v)&&Buffer.from(v.slice(7),'base64').length===64;
function registryTarball(v){
 if(typeof v!=='string')return false;
 try{const u=new URL(v);return u.protocol==='https:'&&u.hostname==='registry.npmjs.org'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.endsWith('.tgz')}
 catch{return false}
}
export function inspectLockfile(manifest,lock){
 const errors=[];
 if(!object(manifest)||!object(lock)||lock.lockfileVersion!==3||!object(lock.packages)||!object(lock.packages['']))return {ok:false,errors:['Invalid v3 lockfile or root manifest'],packageCount:0};
 const root=lock.packages[''];
 if(root.name!==manifest.name||root.version!==manifest.version||lock.name!==manifest.name||lock.version!==manifest.version)errors.push('Package identity mismatch');
 for(const field of ['dependencies','devDependencies','optionalDependencies','peerDependencies']){
  if(canonical(manifest[field])!==canonical(root[field]))errors.push('Dependency declaration mismatch: '+field);
 }
 for(const [name,version] of Object.entries({...manifest.dependencies,...manifest.devDependencies})){
  const p=lock.packages['node_modules/'+name];
  if(!object(p)||typeof p.version!=='string')errors.push('Missing direct package: '+name);
  else if(/^\d+\.\d+\.\d+$/.test(version)&&p.version!==version)errors.push('Pinned direct package mismatch: '+name);
 }
 for(const [p,v] of Object.entries(lock.packages)){
  if(!p)continue;
  if(!object(v)||!p.startsWith('node_modules/')||p.split('/').includes('..')||p.includes('\\')||v.link||typeof v.version!=='string'){errors.push('Invalid package entry: '+p);continue}
  if(v.inBundle===true){
   const i=p.lastIndexOf('/node_modules/'),parent=i<0?null:lock.packages[p.slice(0,i)],name=p.slice(i+14);
   if(!parent||parent.inBundle||!registryTarball(parent.resolved)||!integrity(parent.integrity)||!Array.isArray(parent.bundleDependencies)||!parent.bundleDependencies.includes(name))errors.push('Unverified bundled package: '+p);
  }else if(!registryTarball(v.resolved)||!integrity(v.integrity))errors.push('Unverified registry package: '+p);
 }
 return {ok:errors.length===0,errors,packageCount:Object.keys(lock.packages).length-1};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const result=inspectLockfile(JSON.parse(readFileSync('package.json','utf8')),JSON.parse(readFileSync('package-lock.json','utf8')));console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;}
 catch{console.error('Lockfile or package manifest could not be read');process.exitCode=1;}
}
