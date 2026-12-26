import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-database-time-'));
try{
 const modules=['database-time-policy.ts','reporting-job-contract.ts','translation-job-contract.ts','correction-policy.ts','article-revision.ts','workforce-json-policy.ts'].map(x=>'src/lib/buildpulse/'+x);
 const compiled=spawnSync('tsc',['--strict','--target','ES2017','--lib','dom,dom.iterable,esnext','--module','commonjs','--skipLibCheck','--outDir',out,...modules],{stdio:'inherit',shell:process.platform==='win32'});
 if(compiled.error||compiled.status!==0)throw Error('Database time and workforce policy typecheck failed');
 const tested=spawnSync(process.execPath,['--experimental-transform-types','--test','scripts/database-time-policy.test.mjs','scripts/database-time-integration.test.cjs','scripts/article-revision-time.test.cjs','scripts/workforce-json-policy.test.cjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_TIME_TEST_DIST:out}});
 if(tested.error||tested.status!==0)throw Error('Database time and workforce policy regression failed');
}finally{rmSync(out,{recursive:true,force:true})}
