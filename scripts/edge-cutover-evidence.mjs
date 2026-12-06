import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const hex = /^[a-f0-9]{64}$/;
const revisionPattern = /^[a-f0-9]{40}$/;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_AGE = 24 * 60 * 60 * 1000;
const exactObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function boundedRead(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > MAX_BYTES) throw new Error('Invalid evidence file size or type');
  const bytes = readFileSync(path);
  if (bytes.length < 1 || bytes.length > MAX_BYTES) throw new Error('Invalid evidence file size');
  return bytes;
}
function contained(root, path) {
  const realRoot = realpathSync(root), target = resolve(realRoot, path);
  const actual = realpathSync(target), rel = relative(realRoot, actual);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || actual !== target) throw new Error('Source must be a non-symlink repository file');
  return boundedRead(actual);
}
export function assessCutover({inventoryBytes, evidenceBytes, signature, publicKey, root, revision, target, now = Date.now()}) {
  const errors = [];
  try {
    if (!revisionPattern.test(revision ?? '') || !['staging','production'].includes(target)) throw new Error('Invalid revision or target');
    if (!Number.isFinite(now)) throw new Error('Invalid evaluation time');
    if (![inventoryBytes,evidenceBytes,signature].every(v => Buffer.isBuffer(v) && v.length > 0 && v.length <= MAX_BYTES)) throw new Error('Invalid evidence input');
    const key = createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519' || signature.length !== 64 || !verify(null,evidenceBytes,key,signature)) throw new Error('Invalid Ed25519 signature');
    const inventory = JSON.parse(inventoryBytes), evidence = JSON.parse(evidenceBytes);
    if (!exactObject(inventory) || inventory.schemaVersion !== 1 || !Array.isArray(inventory.functions) || inventory.functions.length === 0) throw new Error('Invalid inventory');
    if (!exactObject(evidence) || evidence.schemaVersion !== 1 || evidence.purpose !== 'buildpulse-edge-parity' || evidence.revision !== revision || evidence.target !== target || evidence.inventorySha256 !== digest(inventoryBytes)) throw new Error('Evidence context mismatch');
    const issued = Date.parse(evidence.issuedAt), expires = Date.parse(evidence.expiresAt);
    if (!Number.isFinite(issued) || !Number.isFinite(expires) || new Date(issued).toISOString() !== evidence.issuedAt || new Date(expires).toISOString() !== evidence.expiresAt || issued > now || expires <= now || expires <= issued || expires - issued > MAX_AGE) throw new Error('Evidence is expired, future-dated or exceeds validity window');
    if (!Array.isArray(evidence.functions) || evidence.functions.length !== inventory.functions.length) throw new Error('Evidence function coverage mismatch');
    const items = new Map();
    for (const row of evidence.functions) {
      if (!exactObject(row) || typeof row.slug !== 'string' || !slugPattern.test(row.slug) || items.has(row.slug)) throw new Error('Invalid or duplicate evidence slug');
      items.set(row.slug,row);
    }
    const seen = new Set();
    for (const item of inventory.functions) {
      if (!exactObject(item) || typeof item.slug !== 'string' || !slugPattern.test(item.slug) || seen.has(item.slug)) throw new Error('Invalid or duplicate inventory slug');
      seen.add(item.slug);
      const row = items.get(item.slug);
      const dispositions = ['existing_source_unverified','archived_for_review','retired_410'];
      if (!dispositions.includes(item.disposition) || !Number.isInteger(item.version) || item.version < 1 || typeof item.verifyJwt !== 'boolean' || typeof item.deployedBundleSha256 !== 'string' || !hex.test(item.deployedBundleSha256)) throw new Error('Invalid inventory metadata: ' + item.slug);
      const expectedPath = item.disposition === 'existing_source_unverified' ? `supabase/functions/${item.slug}/index.ts` : `migration/enteledata/legacy-edge/${item.slug}/index.ts.txt`;
      if (item.sourcePath !== expectedPath || !row || row.version !== item.version || row.disposition !== item.disposition || row.verifyJwt !== item.verifyJwt || row.legacyBundleSha256 !== item.deployedBundleSha256) throw new Error('Function identity mismatch: ' + item.slug);
      if (item.runtimeParityVerified !== true || row.result !== 'pass' || !['targetArtifactSha256','testReportSha256','sourceSha256'].every(k => typeof row[k] === 'string' && hex.test(row[k]))) throw new Error('Missing passing evidence: ' + item.slug);
      if (digest(contained(root,expectedPath)) !== row.sourceSha256) throw new Error('Source digest mismatch: ' + item.slug);
    }
  } catch (error) { errors.push(error instanceof Error ? error.message : 'Evidence validation failed'); }
  return {ok:errors.length === 0,errors};
}
export function checkEvidenceFromEnvironment(root, env = process.env) {
  const required = ['BUILDPULSE_EDGE_EVIDENCE_FILE','BUILDPULSE_EDGE_SIGNATURE_FILE','BUILDPULSE_EDGE_TRUSTED_KEY_FILE','BUILDPULSE_EDGE_TARGET'];
  if (required.some(k => !env[k])) return {ok:false,errors:['External signed evidence configuration is required']};
  try {
    const git = args => execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:10000,stdio:['ignore','pipe','pipe']}).trim();
    if (git(['status','--porcelain','--untracked-files=all'])) throw new Error('Cutover evidence requires a clean checkout');
    const actualRoot = realpathSync(root);
    if (realpathSync(git(['rev-parse','--show-toplevel'])) !== actualRoot) throw new Error('Run from the repository root');
    const external = name => {
      if (!isAbsolute(env[name])) throw new Error('Evidence files require absolute paths');
      const path = realpathSync(env[name]), rel = relative(actualRoot,path);
      if (!(rel === '..' || rel.startsWith('..'+sep) || isAbsolute(rel))) throw new Error('Evidence and trust key must be outside checkout');
      return boundedRead(path);
    };
    return assessCutover({root:actualRoot,revision:git(['rev-parse','HEAD']),target:env.BUILDPULSE_EDGE_TARGET,inventoryBytes:contained(actualRoot,'migration/enteledata/edge-inventory.json'),evidenceBytes:external(required[0]),signature:external(required[1]),publicKey:external(required[2])});
  } catch (error) { return {ok:false,errors:[error instanceof Error ? error.message : 'Evidence check failed']}; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = checkEvidenceFromEnvironment(process.cwd());
  console.log(JSON.stringify(result,null,2));
  if (!result.ok) process.exitCode = 1;
}
