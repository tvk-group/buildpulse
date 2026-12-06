import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-reporting-'));
try{
 const compiled=spawnSync('tsc',['--strict','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir',out,'src/lib/buildpulse/reporting-job-contract.ts'],{stdio:'inherit',shell:process.platform==='win32'});
 if(compiled.error||compiled.status!==0)throw Error('Reporting contract typecheck failed');
 const tested=spawnSync(process.execPath,['--test','scripts/reporting-job-contract.test.cjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_REPORTING_TEST_MODULE:join(out,'reporting-job-contract.js')}});
 if(tested.error||tested.status!==0)throw Error('Reporting contract regression failed');
}finally{rmSync(out,{recursive:true,force:true})}
