import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const segment=/^(?:[A-Za-z0-9_.-]+|\[[A-Za-z0-9_]+\]|\[\.\.\.[A-Za-z0-9_]+\]|\[\[\.\.\.[A-Za-z0-9_]+\]\])$/;
const jobName=/^buildpulse-[a-z0-9]+(?:-[a-z0-9]+)*$/;
function derive(path){
 if(typeof path!=='string'||!path.startsWith('src/app/'))return null;
 const parts=path.slice(8).split('/'),file=parts.pop();
 if(!/^(page|route)\.(tsx|ts|jsx|js)$/.test(file??''))return null;
 if(parts.some(p=>!segment.test(p)||p==='.'||p==='..'||p.startsWith('_')))return null;
 return {route:'/'+parts.join('/'),path,kind:file.startsWith('page.')?'pages':'handlers'};
}
export function checkWeb(snapshot,tracked){
 const errors=[],counts={pages:0,handlers:0};
 if(!obj(snapshot)||snapshot.schemaVersion!==1||!Array.isArray(snapshot.pages)||!Array.isArray(snapshot.handlers)||!Array.isArray(tracked))return {errors:['Invalid web inventory schema'],counts};
 const expected=new Map(),routes=new Set(),seen=new Set();
 for(const path of tracked){
  if(typeof path!=='string'){errors.push('Invalid tracked path');continue;}
  if(!/^src\/app\/(?:.*\/)?(?:page|route)\.(?:tsx|ts|jsx|js)$/.test(path))continue;
  const row=derive(path);
  if(!row){errors.push('Unsupported app route convention: '+path);continue;}
  if(expected.has(path))errors.push('Duplicate tracked path: '+path);
  expected.set(path,row);
 }
 for(const kind of ['pages','handlers']){
  if(snapshot[kind].length===0)errors.push('Empty '+kind+' inventory');
  for(const row of snapshot[kind]){
   if(!obj(row)||typeof row.path!=='string'||typeof row.route!=='string'){errors.push('Invalid '+kind+' entry');continue;}
   const match=expected.get(row.path);
   if(!match||match.kind!==kind||match.route!==row.route){errors.push('Unmatched inventory entry: '+row.path);continue;}
   if(seen.has(row.path)||routes.has(row.route)){errors.push('Duplicate web route: '+row.route);continue;}
   seen.add(row.path);routes.add(row.route);counts[kind]++;
  }
 }
 for(const path of expected.keys())if(!seen.has(path))errors.push('Unmapped route source: '+path);
 return {errors,counts};
}
// Restricted numeric five-field cron subset; reject unsupported syntax rather than guess.
function cronField(field,min,max){
 return field.split(',').every(atom=>{
  const m=/^(\*|\d+|\d+-\d+)(?:\/(\d+))?$/.exec(atom);
  if(!m)return false;
  const [a,b]=m[1]==='*'?[min,max]:m[1].split('-').map(Number);
  const end=b??a,step=m[2]===undefined?1:Number(m[2]);
  return Number.isSafeInteger(a)&&Number.isSafeInteger(end)&&a>=min&&end<=max&&a<=end&&Number.isSafeInteger(step)&&step>=1&&step<=max-min+1&&(!m[2]||m[1]==='*'||b!==undefined);
 });
}
export function validCron(schedule){
 if(typeof schedule!=='string'||schedule.length>120)return false;
 const fields=schedule.split(' '),bounds=[[0,59],[0,23],[1,31],[1,12],[0,6]];
 return fields.length===5&&fields.every((field,i)=>cronField(field,...bounds[i]));
}
export function checkSchedulers(snapshot){
 const errors=[],blockers=[],seen=new Set();
 if(!obj(snapshot)||snapshot.schemaVersion!==1||!Array.isArray(snapshot.jobs)||!snapshot.jobs.length)return {errors:['Invalid or empty scheduler inventory'],blockers,count:0};
 for(const row of snapshot.jobs){
  if(!obj(row)||typeof row.name!=='string'||!jobName.test(row.name)||seen.has(row.name)){errors.push('Invalid or duplicate scheduler name');continue;}
  seen.add(row.name);
  if(!validCron(row.schedule)||typeof row.targetVerified!=='boolean'||typeof row.ownerVerified!=='boolean'){errors.push('Invalid scheduler metadata: '+row.name);continue;}
  if(!row.targetVerified||!row.ownerVerified)blockers.push('Unverified scheduler target or owner: '+row.name);
 }
 return {errors,blockers,count:seen.size};
}
export function inspectInventories(web,scheduler,tracked){
 const w=checkWeb(web,tracked),s=checkSchedulers(scheduler);
 return {errors:[...w.errors,...s.errors],blockers:s.blockers,counts:{...w.counts,schedulers:s.count}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const args=process.argv.slice(2);
  if(args.some(a=>a!=='--inventory-only')||args.length>1)throw Error('Invalid inventory option');
  const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8',timeout:10000,maxBuffer:8*1024*1024}).split('\0').filter(Boolean);
  const read=name=>JSON.parse(readFileSync('migration/enteledata/'+name+'-inventory.json','utf8'));
  const result=inspectInventories(read('web-surface'),read('scheduler'),tracked);
  console.log(JSON.stringify(result,null,2));
  if(result.errors.length||(!args.includes('--inventory-only')&&result.blockers.length))process.exitCode=1;
 }catch{console.error('Migration inventory qualification failed');process.exitCode=1;}
}
