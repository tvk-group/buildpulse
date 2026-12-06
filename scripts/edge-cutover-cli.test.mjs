import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cli=fileURLToPath(new URL('./edge-inventory.mjs',import.meta.url));
const hash=v=>createHash('sha256').update(v).digest('hex');
function fixture(t){
 const base=mkdtempSync(join(tmpdir(),'bp-cutover-cli-'));t.after(()=>rmSync(base,{recursive:true,force:true}));
 const root=join(base,'checkout');mkdirSync(root);
 const source='export const value=1;';
 const sourcePath='supabase/functions/sample/index.ts';
 const inventoryPath='migration/enteledata/edge-inventory.json';
 const item={slug:'sample',version:1,verifyJwt:true,deployedBundleSha256:'a'.repeat(64),sourcePath,disposition:'existing_source_unverified',runtimeParityVerified:true};
 const inventoryBytes=Buffer.from(JSON.stringify({schemaVersion:1,functions:[item]}));
 for(const [path,bytes] of [[sourcePath,source],[inventoryPath,inventoryBytes]]){const file=join(root,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,bytes);}
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 git(['init','-q']);git(['add','.']);git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm','fixture']);
 const keys=generateKeyPairSync('ed25519');
 const now=Date.now();
 const evidenceBytes=Buffer.from(JSON.stringify({schemaVersion:1,purpose:'buildpulse-edge-parity',revision:git(['rev-parse','HEAD']),target:'staging',inventorySha256:hash(inventoryBytes),issuedAt:new Date(now-60000).toISOString(),expiresAt:new Date(now+3600000).toISOString(),functions:[{slug:item.slug,version:1,disposition:item.disposition,verifyJwt:true,legacyBundleSha256:item.deployedBundleSha256,sourceSha256:hash(source),targetArtifactSha256:'b'.repeat(64),testReportSha256:'c'.repeat(64),result:'pass'}]}));
 const env={PATH:process.env.PATH,BUILDPULSE_EDGE_TARGET:'staging',BUILDPULSE_EDGE_EVIDENCE_FILE:join(base,'evidence.json'),BUILDPULSE_EDGE_SIGNATURE_FILE:join(base,'evidence.sig'),BUILDPULSE_EDGE_TRUSTED_KEY_FILE:join(base,'trusted.pem')};
 writeFileSync(env.BUILDPULSE_EDGE_EVIDENCE_FILE,evidenceBytes);writeFileSync(env.BUILDPULSE_EDGE_SIGNATURE_FILE,sign(null,evidenceBytes,keys.privateKey));writeFileSync(env.BUILDPULSE_EDGE_TRUSTED_KEY_FILE,keys.publicKey.export({type:'spki',format:'pem'}));
 const run=(args=[],overrides={})=>spawnSync(process.execPath,[cli,...args],{cwd:root,env:{...env,...overrides},encoding:'utf8',timeout:15000});
 return {root,sourcePath,env,run};
}
test('real git checkout with external signed evidence passes',t=>assert.equal(fixture(t).run().status,0));
test('default cutover CLI denies unsigned boolean-only evidence',t=>{const r=fixture(t).run([],{BUILDPULSE_EDGE_SIGNATURE_FILE:''});assert.equal(r.status,1);assert.match(r.stdout,/configuration is required/);});
test('inventory-only diagnostic remains available without signature',t=>assert.equal(fixture(t).run(['--inventory-only'],{BUILDPULSE_EDGE_SIGNATURE_FILE:''}).status,0));
test('unknown options fail',t=>{const r=fixture(t).run(['--unknown']);assert.equal(r.status,1);assert.match(r.stderr,/Unknown inventory option/);});
test('dirty tracked checkout denied',t=>{const f=fixture(t);writeFileSync(join(f.root,f.sourcePath),'modified');const r=f.run();assert.equal(r.status,1);assert.match(r.stdout,/clean checkout/);});
test('untracked checkout content denied',t=>{const f=fixture(t);writeFileSync(join(f.root,'untracked.txt'),'untracked');const r=f.run();assert.equal(r.status,1);assert.match(r.stdout,/clean checkout/);});
test('relative evidence path denied',t=>{const r=fixture(t).run([],{BUILDPULSE_EDGE_EVIDENCE_FILE:'../evidence.json'});assert.equal(r.status,1);assert.match(r.stdout,/absolute paths/);});
test('staging attestation denied for production CLI',t=>{const r=fixture(t).run([],{BUILDPULSE_EDGE_TARGET:'production'});assert.equal(r.status,1);assert.match(r.stdout,/context mismatch/);});
