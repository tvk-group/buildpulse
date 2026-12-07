#!/usr/bin/env node
/** Offline source inventory only. Never connects to PostgreSQL or executes SQL. */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const MIGRATION_PREFIX = 'supabase/migrations';
export const EXPECTED_PHASE9_FILES = Object.freeze([
  '20261027174500_require_governed_social_membership_rpc.sql',
  '20261027175500_message_ingestion_admission_limits.sql',
]);

// These are source-review observations, not a complete SQL dependency graph.
// Blob pins make stale evidence visible rather than silently reusing it.
export const FUNCTION_DEPENDENCY_EVIDENCE = Object.freeze([
  {
    consumer: '130_revoke_direct_private_helper_execution.sql',
    consumer_blob_sha: 'e95445634a5ce8726f0660260d2d4711f752a74d',
    provider: '130_social_private_authorization_boundary.sql',
    provider_blob_sha: 'bac41666a4f5054afc09671cc56884cb8aecb250',
    functions: [
      'private.buildpulse_social_add_member_impl(uuid,text,text)',
      'private.buildpulse_social_create_conversation_impl(text,text,text[])',
      'private.buildpulse_social_member_role(uuid)',
    ],
    observation: 'REVOKE references functions whose CREATE OR REPLACE declarations are in a file with the same version prefix and a later lexical filename.',
  },
  {
    consumer: '130_revoke_direct_private_helper_execution.sql',
    consumer_blob_sha: 'e95445634a5ce8726f0660260d2d4711f752a74d',
    provider: '131_private_session_inventory_boundary.sql',
    provider_blob_sha: 'a47458f699f34204a692fdcab956fdd8ea32e21a',
    functions: ['private.buildpulse_list_own_sessions_impl()'],
    observation: 'REVOKE references a function whose CREATE OR REPLACE declaration is in the next version prefix.',
  },
]);

const byText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const validSha = value => typeof value === 'string' && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(value);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const gitBlobSha = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

export function validateRepositoryPath(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\') || isAbsolute(value) || /^[A-Za-z]:/.test(value)) {
    throw new Error('Repository paths must be nonempty, relative POSIX paths.');
  }
  if (value.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error('Repository paths cannot contain empty, dot or parent components.');
  }
  return value;
}

export function parseMigrationFilename(filename) {
  if (typeof filename !== 'string' || filename.includes('/') || filename.includes('\\') || filename.includes('\0')) return null;
  const match = /^([0-9]+)_([^\r\n]+)\.sql$/.exec(filename);
  if (!match || !match[2].trim()) return null;
  return { filename, version: match[1], description: match[2] };
}

function issue(code, details) { return { code, ...details }; }

export function inventoryFromTree(input, { snapshot, prefix = MIGRATION_PREFIX } = {}) {
  validateRepositoryPath(prefix);
  const source = snapshot === undefined ? input : input?.[snapshot];
  if (!source || !Array.isArray(source.tree)) throw new Error('Expected a Git tree response; select --snapshot for a combined inventory.');
  const blockers = [];
  if (source.truncated !== false) blockers.push(issue('incomplete_tree_inventory', { message: 'Tree response must explicitly have truncated=false.' }));
  if (!validSha(source.sha)) blockers.push(issue('invalid_source_ref_sha', { message: 'A valid source response SHA is required for pinning.' }));
  const entries = [];
  for (const item of source.tree) {
    validateRepositoryPath(item?.path);
    if (!item.path.startsWith(`${prefix}/`)) continue;
    if (item.type === 'tree') continue;
    const relative = item.path.slice(prefix.length + 1);
    if (!/\.sql$/i.test(relative)) continue;
    if (relative.includes('/')) {
      blockers.push(issue('nested_migration_file', { path: item.path, message: 'Nested SQL is not treated as an ordinary migration.' }));
      continue;
    }
    if (!['100644', '100755'].includes(item.mode) || item.type !== 'blob') {
      blockers.push(issue('unsupported_migration_entry', { path: item.path, mode: item.mode ?? null, type: item.type ?? null }));
      continue;
    }
    if (!validSha(item.sha)) blockers.push(issue('invalid_blob_sha', { path: item.path }));
    entries.push({
      path: item.path,
      filename: relative,
      git_blob_sha: validSha(item.sha) ? item.sha : null,
      sha256: null,
      size_bytes: Number.isSafeInteger(item.size) && item.size >= 0 ? item.size : null,
      mode: item.mode ?? null,
    });
  }
  return {
    source: { kind: 'git_tree_response', snapshot: snapshot ?? null, source_ref_sha: source.sha ?? null, prefix },
    entries,
    blockers,
  };
}

export function inventoryFromDirectory(directory, { prefix = MIGRATION_PREFIX } = {}) {
  validateRepositoryPath(prefix);
  const absolute = resolve(directory);
  const rootStat = lstatSync(absolute);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Migration directory must be a real directory, not a symlink.');
  const entries = [];
  const blockers = [];
  for (const name of readdirSync(absolute).sort(byText)) {
    const path = join(absolute, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      blockers.push(issue('nested_migration_directory', { path: `${prefix}/${name}`, message: 'Nested directories require manual review; they are not traversed.' }));
      continue;
    }
    if (!/\.sql$/i.test(name)) continue;
    if (!stat.isFile() || stat.isSymbolicLink()) {
      blockers.push(issue('unsupported_migration_entry', { path: `${prefix}/${name}`, message: 'Only regular migration files are read.' }));
      continue;
    }
    const bytes = readFileSync(path);
    entries.push({ path: `${prefix}/${name}`, filename: name, git_blob_sha: gitBlobSha(bytes), sha256: sha256(bytes), size_bytes: bytes.length, mode: 'filesystem_regular_file' });
  }
  return { source: { kind: 'local_directory', directory: absolute, source_ref_sha: null, prefix }, entries, blockers };
}

export function auditInventory(inventory, { expectedFiles = EXPECTED_PHASE9_FILES, dependencies = FUNCTION_DEPENDENCY_EVIDENCE } = {}) {
  const blockers = [...inventory.blockers];
  const warnings = [];
  const migrations = [];
  const seenPaths = new Set();
  for (const entry of inventory.entries) {
    if (seenPaths.has(entry.path)) blockers.push(issue('duplicate_path', { path: entry.path }));
    seenPaths.add(entry.path);
    const parsed = parseMigrationFilename(entry.filename);
    if (!parsed) {
      blockers.push(issue('invalid_migration_filename', { path: entry.path, message: 'Expected <digits>_<nonempty-name>.sql.' }));
      continue;
    }
    migrations.push({ ...entry, version: parsed.version });
  }
  migrations.sort((a, b) => byText(a.filename, b.filename));
  if (migrations.length === 0) blockers.push(issue('no_migrations', { message: 'No valid migration files were inventoried.' }));
  const versions = new Map();
  for (const migration of migrations) {
    if (!versions.has(migration.version)) versions.set(migration.version, []);
    versions.get(migration.version).push(migration.path);
  }
  const duplicateVersions = [...versions].filter(([, paths]) => paths.length > 1).sort(([a], [b]) => byText(a, b)).map(([version, paths]) => ({ version, paths }));
  blockers.push(...duplicateVersions.map(item => issue('duplicate_migration_version', item)));
  for (const filename of expectedFiles) {
    if (!parseMigrationFilename(filename)) throw new Error(`Invalid expected migration filename: ${filename}`);
    if (!migrations.some(m => m.filename === filename)) blockers.push(issue('expected_migration_missing', { filename, message: 'Known Phase9 source reconciliation remains incomplete.' }));
  }
  const widths = [...new Set(migrations.map(m => m.version.length))].sort((a, b) => a - b);
  if (widths.length > 1) warnings.push(issue('mixed_version_widths', { widths, message: 'Listing order is lexical filename order only; this report does not choose a database replay sequence.' }));
  const dependencyReview = [];
  for (const dependency of dependencies) {
    const consumer = migrations.find(m => m.filename === dependency.consumer);
    const provider = migrations.find(m => m.filename === dependency.provider);
    if (!consumer) continue;
    const evidenceMatches = consumer.git_blob_sha === dependency.consumer_blob_sha && provider?.git_blob_sha === dependency.provider_blob_sha;
    const observation = {
      ...dependency,
      evidence_status: !provider ? 'provider_source_missing' : evidenceMatches ? 'blob_pins_match' : 'blob_pins_changed',
      consumer_version: consumer.version,
      provider_version: provider?.version ?? null,
      same_version: provider ? provider.version === consumer.version : null,
      provider_lexically_after_consumer: provider ? byText(provider.filename, consumer.filename) > 0 : null,
      limitation: 'Known source references only. Earlier definitions, dynamic SQL, deployed history and clean database replay were not evaluated.',
    };
    dependencyReview.push(observation);
    warnings.push(issue(evidenceMatches ? 'function_dependency_order_review' : 'function_dependency_evidence_requires_refresh', { consumer: dependency.consumer, provider: dependency.provider, evidence_status: observation.evidence_status }));
  }
  return {
    schema_version: 1,
    audit_kind: 'offline_migration_source_inventory',
    inventory_status: blockers.length ? 'BLOCKED' : 'INVENTORY_CHECKS_PASSED',
    database_validation: { status: 'NOT_PERFORMED', note: 'Passing this audit is not evidence that migrations replay, are deployed, or preserve application behavior.' },
    source: inventory.source,
    counts: { migrations: migrations.length, unique_version_prefixes: versions.size, duplicate_version_prefixes: duplicateVersions.length, files_with_duplicate_version: duplicateVersions.reduce((n, x) => n + x.paths.length, 0), blockers: blockers.length, warnings: warnings.length },
    blockers,
    warnings,
    dependency_review: dependencyReview,
    listing_order: 'lexical_filename_order; not a certified execution order',
    migrations,
    operations: { database_connected: false, sql_executed: false, migrations_renamed: false, migration_contents_modified: false },
  };
}

export function createManifest(report) {
  const files = report.migrations.map(({ path, version, git_blob_sha, sha256: contentSha256, size_bytes }) => ({ path, version, git_blob_sha, sha256: contentSha256, size_bytes }));
  return {
    schema_version: 1,
    manifest_kind: 'migration_source_manifest',
    source: report.source,
    file_list_sha256: sha256(JSON.stringify(files)),
    file_count: files.length,
    inventory_status: report.inventory_status,
    database_validation: 'NOT_PERFORMED',
    note: 'Source response SHA and individual Git blob hashes pin the supplied inventory. This is not a database backup, migration-history export, or replay certification.',
    files,
  };
}

export function runCli(argv) {
  try {
    const { values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
      tree: { type: 'string' }, snapshot: { type: 'string' }, directory: { type: 'string' },
      output: { type: 'string' }, manifest: { type: 'string' }, help: { type: 'boolean' },
    } });
    if (values.help) {
      process.stdout.write('Offline BuildPulse migration source inventory. No SQL is executed.\n\nUsage:\n  node scripts/audit-migration-inventory.mjs --directory supabase/migrations\n  node scripts/audit-migration-inventory.mjs --tree source_inventory.json --snapshot main --output audit.json --manifest manifest.json\n\nExit 0: inventory checks passed (database unvalidated). Exit 1: inventory blockers. Exit 2: invalid input or I/O error.\n');
      return 0;
    }
    if (values.tree && values.directory) throw new Error('Use either --tree or --directory, not both.');
    if (values.snapshot && !values.tree) throw new Error('--snapshot requires --tree.');
    const inputs = [values.tree, values.directory].filter(Boolean).map(p => resolve(p));
    const outputs = [values.output, values.manifest].filter(Boolean).map(p => resolve(p));
    if (new Set(outputs).size !== outputs.length) throw new Error('--output and --manifest must be distinct paths.');
    const migrationDirectory = resolve(values.directory ?? MIGRATION_PREFIX);
    for (const target of outputs) {
      if (inputs.includes(target)) throw new Error('An output cannot overwrite an input.');
      const within = relative(migrationDirectory, target);
      const insideDirectory = within === '' || (within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
      if (insideDirectory) throw new Error('Reports cannot be written inside the migration directory.');
    }
    const inventory = values.tree
      ? inventoryFromTree(JSON.parse(readFileSync(resolve(values.tree), 'utf8')), { snapshot: values.snapshot })
      : inventoryFromDirectory(migrationDirectory);
    const report = auditInventory(inventory);
    const rendered = `${JSON.stringify(report, null, 2)}\n`;
    if (values.output) writeFileSync(resolve(values.output), rendered, { flag: 'wx' });
    else process.stdout.write(rendered);
    if (values.manifest) writeFileSync(resolve(values.manifest), `${JSON.stringify(createManifest(report), null, 2)}\n`, { flag: 'wx' });
    return report.blockers.length ? 1 : 0;
  } catch (error) {
    process.stderr.write(`Migration inventory error: ${error.message}\n`);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = runCli(process.argv.slice(2));
