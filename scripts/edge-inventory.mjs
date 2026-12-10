import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkEvidenceFromEnvironment } from './edge-cutover-evidence.mjs';

const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validHash = /^[a-f0-9]{64}$/;
const dispositions = new Set(['existing_source_unverified', 'archived_for_review', 'retired_410']);

export function assessInventory(snapshot, root) {
  const errors = [], blockers = [], seen = new Set();
  if (snapshot?.schemaVersion !== 1 || !Array.isArray(snapshot.functions)) {
    return { errors: ['Invalid inventory schema'], blockers, count: 0 };
  }
  if (!snapshot.functions.length) errors.push('Empty function inventory');
  for (const item of snapshot.functions) {
    if (!item || typeof item.slug !== 'string' || !validSlug.test(item.slug)) {
      errors.push('Invalid function slug'); continue;
    }
    const slug = item.slug;
    if (seen.has(slug)) { errors.push(`Duplicate function: ${slug}`); continue; }
    seen.add(slug);
    if (!Number.isInteger(item.version) || item.version < 1 || !validHash.test(item.deployedBundleSha256 ?? '') || typeof item.verifyJwt !== 'boolean' || !dispositions.has(item.disposition)) {
      errors.push(`Invalid metadata: ${slug}`); continue;
    }
    const expected = item.disposition === 'existing_source_unverified'
      ? `supabase/functions/${slug}/index.ts`
      : `migration/enteledata/legacy-edge/${slug}/index.ts.txt`;
    if (item.sourcePath !== expected) { errors.push(`Invalid source path: ${slug}`); continue; }
    const file = resolve(root, expected);
    if (!existsSync(file)) { errors.push(`Missing source: ${slug}`); continue; }
    const source = readFileSync(file, 'utf8');
    if (!source.trim()) errors.push(`Empty source: ${slug}`);
    if (item.disposition === 'retired_410' && !/status\s*:\s*410\b/.test(source)) errors.push(`Retirement contract missing: ${slug}`);
    if (item.runtimeParityVerified !== true) blockers.push(`Unverified runtime parity: ${slug}`);
  }
  const edgeRoot = resolve(root, 'supabase/functions');
  if (existsSync(edgeRoot)) {
    for (const entry of readdirSync(edgeRoot, {withFileTypes: true})) {
      if (entry.isDirectory() && existsSync(resolve(edgeRoot, entry.name, 'index.ts')) && !seen.has(entry.name)) errors.push(`Source not mapped: ${entry.name}`);
    }
  }
  return { errors, blockers, count: seen.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const root = process.cwd();
    const snapshot = JSON.parse(readFileSync(resolve(root, 'migration/enteledata/edge-inventory.json'), 'utf8'));
    const result = assessInventory(snapshot, root);
    console.log(JSON.stringify(result, null, 2));
    const inventoryOnly = process.argv.includes('--inventory-only');
    if (process.argv.slice(2).some(arg => arg !== '--inventory-only')) throw new Error('Unknown inventory option');
    if (result.errors.length || (!inventoryOnly && result.blockers.length)) process.exitCode = 1;
    if (!inventoryOnly) {
      const evidence = checkEvidenceFromEnvironment(root);
      console.log(JSON.stringify({signedEvidence:evidence}, null, 2));
      if (!evidence.ok) process.exitCode = 1;
    }
  } catch (error) { console.error(error instanceof Error ? error.message : 'Inventory check failed'); process.exitCode = 1; }
}
