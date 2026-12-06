import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

// Parse syntax instead of matching text: escaped newlines inside strings,
// comments, regular expressions and template literals are legitimate source.
export function syntaxFindings(source,file){
 const parsed=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,file.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 return parsed.parseDiagnostics.map(d=>{
  const pos=parsed.getLineAndCharacterOfPosition(d.start??0);
  return {file,line:pos.line+1,column:pos.character+1,code:d.code};
 });
}
export function inspectSourceTree(root){
 const findings=[];let files=0;
 function walk(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   const file=path.join(dir,entry.name),relative=path.relative(root,file);
   if(entry.isSymbolicLink()){findings.push({file:relative,code:'symbolic_link'});continue}
   if(entry.isDirectory()){walk(file);continue}
   if(!/\.tsx?$/.test(entry.name))continue;
   if(!entry.isFile()){findings.push({file:relative,code:'not_regular_file'});continue}
   files++;findings.push(...syntaxFindings(fs.readFileSync(file,'utf8'),relative));
  }
 }
 if(!fs.lstatSync(root).isDirectory())throw Error('Source root must be a regular directory');
 walk(root);
 if(!files)findings.push({file:'.',code:'empty_source_tree'});
 return {ok:findings.length===0,files,findings};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  const result=inspectSourceTree(path.resolve(process.cwd(),'src'));
  console.log(JSON.stringify(result,null,2));
  if(!result.ok)process.exitCode=1;
 }catch{console.error('BuildPulse source syntax preflight failed');process.exitCode=1}
}
