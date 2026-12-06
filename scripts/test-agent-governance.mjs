import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-agent-governance-'));
try{
 const compile=spawnSync('tsc',['--strict','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir',out,'src/lib/buildpulse/read-only-agent-policy.ts','src/lib/buildpulse/agent-review-policy.ts'],{stdio:'inherit',shell:process.platform==='win32'});
 if(compile.error||compile.status!==0)throw Error('Agent governance typecheck failed');
 const run=spawnSync(process.execPath,['--test','scripts/agent-governance.test.cjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_AGENT_TEST_DIST:out}});
 if(run.error||run.status!==0)throw Error('Agent governance regression failed');
}finally{rmSync(out,{recursive:true,force:true})}
