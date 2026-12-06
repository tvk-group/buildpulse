import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-news-policy-'));
try{
 const compiler=spawnSync('tsc',['--strict','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir',out,'src/lib/buildpulse/news-card-policy.ts','src/lib/buildpulse/correction-policy.ts'],{stdio:'inherit',shell:process.platform==='win32'});
 if(compiler.error||compiler.status!==0)throw new Error('News policy typecheck failed');
 const tests=spawnSync(process.execPath,['--test','scripts/news-card-policy.test.cjs','scripts/correction-policy.test.cjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_NEWS_TEST_MODULE:join(out,'news-card-policy.js'),BUILDPULSE_CORRECTION_TEST_MODULE:join(out,'correction-policy.js')}});
 if(tests.error||tests.status!==0)throw new Error('News publication policy regression failed');
}finally{rmSync(out,{recursive:true,force:true})}
