import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'bp-ai-reservation-'));
try{
 const compiled=spawnSync('tsc',['--strict','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir',out,'src/lib/buildpulse/ai-reservation-policy.ts','src/lib/buildpulse/ai-provider-transport-policy.ts','src/lib/buildpulse/public-chat-policy.ts'],{stdio:'inherit',shell:process.platform==='win32'});
 if(compiled.error||compiled.status!==0)throw Error('AI reservation policy typecheck failed');
 const tested=spawnSync(process.execPath,['--test','scripts/ai-reservation-policy.test.cjs','scripts/ai-provider-transport.test.cjs','scripts/public-chat-policy.test.cjs','scripts/ubr5-ai-integration.test.cjs'],{stdio:'inherit',env:{...process.env,BUILDPULSE_AI_RESERVATION_TEST_MODULE:join(out,'ai-reservation-policy.js'),BUILDPULSE_AI_TRANSPORT_TEST_MODULE:join(out,'ai-provider-transport-policy.js'),BUILDPULSE_PUBLIC_CHAT_TEST_MODULE:join(out,'public-chat-policy.js')}});
 if(tested.error||tested.status!==0)throw Error('AI reservation regression failed');
}finally{rmSync(out,{recursive:true,force:true})}
