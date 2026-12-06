import {readFileSync,readdirSync,lstatSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Lexical preflight only; PostgreSQL execution remains the authoritative gate.
export function sqlLexicalErrors(sql){
 const errors=[];let i=0,line=1;
 const step=()=>{if(sql[i++]==='\n')line++};
 const skipTo=end=>{while(i<end)step()};
 while(i<sql.length){
  const start=line;
  if(sql.startsWith('--',i)){while(i<sql.length&&sql[i]!=='\n')step();continue}
  if(sql.startsWith('/*',i)){
   let depth=1;i+=2;
   while(i<sql.length&&depth){if(sql.startsWith('/*',i)){depth++;i+=2}else if(sql.startsWith('*/',i)){depth--;i+=2}else step()}
   if(depth)errors.push(`line ${start}: unclosed block comment`);continue;
  }
  if(sql[i]==="'"||sql[i]==='"'){
   const quote=sql[i],escape=quote==="'"&&/[eE]/.test(sql[i-1]??'')&&!/[\w$]/.test(sql[i-2]??'');let closed=false;i++;
   while(i<sql.length){if(escape&&sql[i]==='\\'){step();if(i<sql.length)step();continue}if(sql[i]===quote){i++;if(sql[i]===quote){i++;continue}closed=true;break}step()}
   if(!closed)errors.push(`line ${start}: unclosed quoted string or identifier`);continue;
  }
  if(sql[i]==='$'){
   // Embedded dollar signs in unquoted identifiers are valid PostgreSQL syntax.
   if(i>0&&/[A-Za-z0-9_$]/.test(sql[i-1])){step();continue}
   const tail=sql.slice(i),tag=/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/.exec(tail)?.[0];
   if(tag){const end=sql.indexOf(tag,i+tag.length);if(end<0){errors.push(`line ${start}: unclosed dollar quote ${tag}`);break}skipTo(end+tag.length);continue}
   const parameter=/^\$[0-9]+/.exec(tail)?.[0];if(parameter){i+=parameter.length;continue}
   errors.push(`line ${start}: malformed dollar quote or parameter`);
  }
  step();
 }
 return errors;
}
export function checkMigrationSql(root){
 const errors=[];let count=0;
 const dirs=['candidates','tests'];
 for(const dir of dirs){
  const base=resolve(root,'migration/enteledata',dir);
  const entries=readdirSync(base,{withFileTypes:true}).filter(e=>e.name.endsWith('.sql')).sort((a,b)=>a.name.localeCompare(b.name));
  if(!entries.length)errors.push('Empty migration '+dir+' inventory');
  for(const entry of entries){
   const path=dir+'/'+entry.name;count++;
   if(!entry.isFile()||!lstatSync(join(base,entry.name)).isFile()){errors.push(path+': not a regular SQL file');continue}
   const source=readFileSync(join(base,entry.name),'utf8');
   if(!source.trim())errors.push(path+': empty SQL file');
   for(const error of sqlLexicalErrors(source))errors.push(path+': '+error);
  }
 }
 return {ok:errors.length===0,count,errors};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const result=checkMigrationSql(process.cwd());console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1}
 catch{console.error('Migration SQL lexical preflight failed');process.exitCode=1}
}
