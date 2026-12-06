import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
const dir=mkdtempSync(join(tmpdir(),"bp-translation-queue-"));
const modules=["article-translation-policy.ts","translation-job-contract.ts","translation-public-policy.ts"].map(x=>"src/lib/buildpulse/"+x);
try{
 const compiled=spawnSync("tsc",["--strict","--target","ES2022","--module","commonjs","--skipLibCheck","--outDir",dir,...modules],{stdio:"inherit",shell:process.platform==="win32"});
 if(compiled.error||compiled.status!==0)throw new Error("Queue policy typecheck failed");
 const tested=spawnSync(process.execPath,["--test","scripts/translation-queue.test.cjs"],{stdio:"inherit",env:{...process.env,BUILDPULSE_QUEUE_TEST_DIST:dir}});
 if(tested.error||tested.status!==0)throw new Error("Queue policy tests failed");
}finally{rmSync(dir,{recursive:true,force:true})}
