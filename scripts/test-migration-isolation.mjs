import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-backend-policy-'));
try{
 const c=spawnSync('tsc',['--strict','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir',out,'src/lib/supabase/backend-config-policy.ts'],{stdio:'inherit',shell:process.platform==='win32'});
 if(c.error||c.status!==0)throw Error('Backend policy typecheck failed');
 const t=spawnSync(process.execPath,['--test','scripts/backend-config-policy.test.cjs','scripts/check-lockfile.test.mjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_BACKEND_TEST_MODULE:join(out,'backend-config-policy.js')}});
 if(t.error||t.status!==0)throw Error('Backend and lockfile policy tests failed');
}finally{rmSync(out,{recursive:true,force:true})}
