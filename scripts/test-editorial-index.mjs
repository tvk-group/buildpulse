import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-editorial-index-'));
try{
 const compiler=spawnSync('tsc',['--strict','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir',out,'src/lib/buildpulse/editorial-review-policy.ts','src/lib/buildpulse/news-index-policy.ts'],{stdio:'inherit',shell:process.platform==='win32'});
 if(compiler.error||compiler.status!==0)throw new Error('Editorial policy typecheck failed');
 const tests=spawnSync(process.execPath,['--test','scripts/editorial-index.test.cjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_EDITORIAL_TEST_DIST:out}});
 if(tests.error||tests.status!==0)throw new Error('Editorial policy regression failed');
}finally{rmSync(out,{recursive:true,force:true})}
