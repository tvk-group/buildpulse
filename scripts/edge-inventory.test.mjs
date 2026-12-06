import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { assessInventory } from './edge-inventory.mjs';
const base = {slug:'example-agent',version:1,verifyJwt:false,deployedBundleSha256:'a'.repeat(64),sourcePath:'supabase/functions/example-agent/index.ts',disposition:'existing_source_unverified',runtimeParityVerified:false};
function fixture(t, entries, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bp-edge-'));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  for (const [path, content] of Object.entries(files)) { const target=join(root,path); mkdirSync(dirname(target),{recursive:true}); writeFileSync(target,content); }
  return assessInventory({schemaVersion:1,functions:entries},root);
}
test('valid source is still blocked until runtime parity is verified', t=>{const r=fixture(t,[base],{[base.sourcePath]:'export const x=1;'});assert.equal(r.errors.length,0);assert.equal(r.blockers.length,1);});
test('verified runtime can pass the inventory gate', t=>{const r=fixture(t,[{...base,runtimeParityVerified:true}],{[base.sourcePath]:'export const x=1;'});assert.equal(r.errors.length+r.blockers.length,0);});
test('rejects an empty inventory', t=>assert.match(fixture(t,[]).errors[0],/Empty/));
test('rejects duplicate slugs', t=>assert.ok(fixture(t,[base,base],{[base.sourcePath]:'x'}).errors.some(x=>x.includes('Duplicate'))));
test('rejects missing source', t=>assert.match(fixture(t,[base]).errors[0],/Missing/));
test('rejects blank source', t=>assert.match(fixture(t,[base],{[base.sourcePath]:'  '}).errors[0],/Empty/));
test('rejects traversal slugs', t=>assert.match(fixture(t,[{...base,slug:'../secret'}]).errors[0],/Invalid function slug/));
test('rejects redirected source paths', t=>assert.match(fixture(t,[{...base,sourcePath:'../secret'}]).errors[0],/Invalid source path/));
test('rejects malformed metadata', t=>assert.match(fixture(t,[{...base,deployedBundleSha256:'abc'}]).errors[0],/Invalid metadata/));
test('detects unmapped repository function', t=>assert.ok(fixture(t,[base],{[base.sourcePath]:'x','supabase/functions/extra/index.ts':'x'}).errors.some(x=>x.includes('Source not mapped'))));
test('retired endpoint must preserve 410', t=>{const item={...base,disposition:'retired_410',sourcePath:'migration/enteledata/legacy-edge/example-agent/index.ts.txt'};assert.match(fixture(t,[item],{[item.sourcePath]:'new Response("ok",{status:200})'}).errors[0],/Retirement contract/);assert.equal(fixture(t,[item],{[item.sourcePath]:'new Response("gone",{status:410})'}).errors.length,0);});
