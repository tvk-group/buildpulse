import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  auditInventory, createManifest, EXPECTED_PHASE9_FILES, FUNCTION_DEPENDENCY_EVIDENCE,
  inventoryFromDirectory, inventoryFromTree, parseMigrationFilename, validateRepositoryPath,
} from '../scripts/audit-migration-inventory.mjs';

const cli = fileURLToPath(new URL('../scripts/audit-migration-inventory.mjs', import.meta.url));
const hash = 'a'.repeat(40);
const blob = (name, overrides = {}) => ({ path: `supabase/migrations/${name}`, type: 'blob', mode: '100644', sha: hash, size: 9, ...overrides });
const tree = (files, overrides = {}) => ({ sha: 'b'.repeat(40), truncated: false, tree: files, ...overrides });
const auditTree = files => auditInventory(inventoryFromTree(tree(files)), { expectedFiles: [], dependencies: [] });
const codes = report => report.blockers.map(b => b.code);

function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'bp-migration-inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function writeMigrations(directory, names) {
  mkdirSync(directory, { recursive: true });
  for (const name of names) writeFileSync(join(directory, name), '-- synthetic fixture\n');
}
function execute(args, cwd) { return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' }); }

test('filename parser preserves leading-zero and timestamp versions as strings', () => {
  assert.deepEqual(parseMigrationFilename('007_seven.sql'), { filename: '007_seven.sql', version: '007', description: 'seven' });
  assert.equal(parseMigrationFilename('20261207123456_review.sql').version, '20261207123456');
});

test('large version prefixes never pass through lossy JavaScript numbers', () => {
  const version = '99999999999999999999999999999999';
  assert.equal(parseMigrationFilename(`${version}_large.sql`).version, version);
});

test('malformed filenames and path components are rejected by the filename parser', () => {
  for (const name of ['README.md', '001.sql', '001_.sql', '001_   .sql', 'abc_change.sql', '001_change.SQL', '../001_escape.sql', 'sub/001_nested.sql', 'sub\\001_nested.sql', '001_new\nline.sql', '001_null\0.sql']) {
    assert.equal(parseMigrationFilename(name), null, name);
  }
});

test('repository paths reject traversal, drive names, backslashes and empty components', () => {
  for (const path of ['../x', '/x', 'C:/x', 'C:\\x', 'a//b', 'a/./b', 'a/../b', 'a\\b', 'a\0b', '']) {
    assert.throws(() => validateRepositoryPath(path), undefined, path);
  }
  assert.equal(validateRepositoryPath('supabase/migrations/001_ok.sql'), 'supabase/migrations/001_ok.sql');
});

test('local audit inventories SQL, ignores documentation and records no database execution', t => {
  const root = temporary(t);
  writeMigrations(root, ['001_first.sql', '002_second.sql']);
  writeFileSync(join(root, 'README.md'), 'ignored');
  const report = auditInventory(inventoryFromDirectory(root), { expectedFiles: [], dependencies: [] });
  assert.equal(report.inventory_status, 'INVENTORY_CHECKS_PASSED');
  assert.equal(report.counts.migrations, 2);
  assert.equal(report.database_validation.status, 'NOT_PERFORMED');
  assert.deepEqual(report.operations, { database_connected: false, sql_executed: false, migrations_renamed: false, migration_contents_modified: false });
});

test('duplicate exact version prefixes are blockers and count implicated files', () => {
  const report = auditTree([blob('130_a.sql'), blob('130_b.sql'), blob('131_c.sql')]);
  assert.equal(report.inventory_status, 'BLOCKED');
  assert.equal(report.counts.duplicate_version_prefixes, 1);
  assert.equal(report.counts.files_with_duplicate_version, 2);
  assert.deepEqual(report.blockers[0].paths, ['supabase/migrations/130_a.sql', 'supabase/migrations/130_b.sql']);
});

test('version strings are not silently normalized into different database identities', () => {
  const report = auditTree([blob('1_a.sql'), blob('01_b.sql')]);
  assert.equal(report.counts.duplicate_version_prefixes, 0);
  assert.ok(report.warnings.some(w => w.code === 'mixed_version_widths'));
});

test('local manifests hash raw file bytes using Git blob framing', t => {
  const root = temporary(t);
  writeFileSync(join(root, '001_hello.sql'), 'hello\n');
  const report = auditInventory(inventoryFromDirectory(root), { expectedFiles: [], dependencies: [] });
  assert.equal(report.migrations[0].git_blob_sha, 'ce013625030ba8dba906f756967f9e9ca394464a');
  assert.equal(report.migrations[0].size_bytes, 6);
  assert.equal(report.migrations[0].sha256, '5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03');
});

test('local symlinked SQL files are blocked without reading their target', t => {
  const root = temporary(t);
  writeMigrations(root, ['001_first.sql']);
  const outside = join(root, 'outside.txt');
  writeFileSync(outside, 'fixture target');
  symlinkSync(outside, join(root, '002_link.sql'));
  const report = auditInventory(inventoryFromDirectory(root), { expectedFiles: [], dependencies: [] });
  assert.ok(codes(report).includes('unsupported_migration_entry'));
  assert.equal(report.counts.migrations, 1);
});

test('symlinked migration root is rejected before traversal', t => {
  const root = temporary(t);
  const target = join(root, 'real');
  writeMigrations(target, ['001_first.sql']);
  const link = join(root, 'link');
  symlinkSync(target, link, 'dir');
  assert.throws(() => inventoryFromDirectory(link), /real directory/);
});

test('nested directories are reported and never silently scanned as migrations', t => {
  const root = temporary(t);
  writeMigrations(root, ['001_first.sql']);
  writeMigrations(join(root, 'nested'), ['002_second.sql']);
  const report = auditInventory(inventoryFromDirectory(root), { expectedFiles: [], dependencies: [] });
  assert.ok(codes(report).includes('nested_migration_directory'));
  assert.equal(report.counts.migrations, 1);
});

test('truncated or unspecified tree completeness blocks a clean result', () => {
  for (const truncated of [true, undefined]) {
    const report = auditInventory(inventoryFromTree(tree([blob('001_first.sql')], { truncated })), { expectedFiles: [], dependencies: [] });
    assert.ok(codes(report).includes('incomplete_tree_inventory'));
  }
});

test('tree snapshots require explicit selection and preserve the source response SHA', () => {
  const combined = { main: tree([blob('001_first.sql')]), candidate: tree([blob('002_second.sql')], { sha: 'c'.repeat(40) }) };
  assert.throws(() => inventoryFromTree(combined), /select --snapshot/);
  const inventory = inventoryFromTree(combined, { snapshot: 'candidate' });
  assert.equal(inventory.source.source_ref_sha, 'c'.repeat(40));
  assert.equal(inventory.entries[0].filename, '002_second.sql');
  assert.throws(() => inventoryFromTree(combined, { snapshot: 'missing' }), /Expected a Git tree/);
});

test('tree path scope excludes similarly named directories and flags nested SQL', () => {
  const report = auditTree([
    blob('001_first.sql'),
    blob('002_external.sql', { path: 'supabase/migrations-other/002_external.sql' }),
    blob('nested/003_nested.sql'),
  ]);
  assert.equal(report.counts.migrations, 1);
  assert.ok(codes(report).includes('nested_migration_file'));
});

test('tree traversal paths are input errors even if they resemble migration names', () => {
  assert.throws(() => inventoryFromTree(tree([blob('../001_escape.sql')])), /parent components/);
});

test('tree symlink and malformed blob identities cannot produce a clean pinned inventory', () => {
  const report = auditTree([blob('001_link.sql', { mode: '120000' }), blob('002_bad_hash.sql', { sha: 'not-a-sha' })]);
  assert.ok(codes(report).includes('unsupported_migration_entry'));
  assert.ok(codes(report).includes('invalid_blob_sha'));
});

test('tree SQL entries require a regular-file Git mode', () => {
  for (const mode of ['040000', '160000', undefined]) {
    assert.ok(codes(auditTree([blob('001_invalid.sql', { mode })])).includes('unsupported_migration_entry'));
  }
  assert.equal(auditTree([blob('001_executable.sql', { mode: '100755' })]).inventory_status, 'INVENTORY_CHECKS_PASSED');
});

test('duplicate paths are separately visible even when a tree response repeats entries', () => {
  const report = auditTree([blob('001_first.sql'), blob('001_first.sql')]);
  assert.ok(codes(report).includes('duplicate_path'));
});

test('empty inventories are blockers rather than vacuous success', () => {
  assert.ok(codes(auditTree([])).includes('no_migrations'));
});

test('known missing Phase9 files are individually reported and cease blocking when present', () => {
  const missing = auditInventory(inventoryFromTree(tree([blob('001_first.sql')])));
  assert.deepEqual(missing.blockers.filter(b => b.code === 'expected_migration_missing').map(b => b.filename), EXPECTED_PHASE9_FILES);
  const present = auditInventory(inventoryFromTree(tree(EXPECTED_PHASE9_FILES.map(name => blob(name)))));
  assert.equal(present.blockers.length, 0);
});

test('dependency observations distinguish matching source evidence from complete replay proof', () => {
  const rule = FUNCTION_DEPENDENCY_EVIDENCE[0];
  const report = auditInventory(inventoryFromTree(tree([
    blob(rule.consumer, { sha: rule.consumer_blob_sha }), blob(rule.provider, { sha: rule.provider_blob_sha }),
  ])), { expectedFiles: [], dependencies: [rule] });
  assert.equal(report.dependency_review[0].evidence_status, 'blob_pins_match');
  assert.equal(report.dependency_review[0].same_version, true);
  assert.equal(report.dependency_review[0].provider_lexically_after_consumer, true);
  assert.equal(report.database_validation.status, 'NOT_PERFORMED');
  assert.ok(report.dependency_review[0].limitation.includes('Earlier definitions'));
});

test('changed function evidence hashes are labeled stale instead of reused as proof', () => {
  const rule = FUNCTION_DEPENDENCY_EVIDENCE[0];
  const report = auditInventory(inventoryFromTree(tree([blob(rule.consumer), blob(rule.provider)])), { expectedFiles: [], dependencies: [rule] });
  assert.equal(report.dependency_review[0].evidence_status, 'blob_pins_changed');
  assert.ok(report.warnings.some(w => w.code === 'function_dependency_evidence_requires_refresh'));
});

test('canonical manifest output is deterministic regardless of tree listing order', () => {
  const a = createManifest(auditTree([blob('002_b.sql'), blob('001_a.sql')]));
  const b = createManifest(auditTree([blob('001_a.sql'), blob('002_b.sql')]));
  assert.deepEqual(a, b);
  assert.equal(a.database_validation, 'NOT_PERFORMED');
  assert.equal(a.files[0].path, 'supabase/migrations/001_a.sql');
  assert.match(a.file_list_sha256, /^[a-f0-9]{64}$/);
});

test('CLI exits 1 for blockers and preserves source bytes', t => {
  const root = temporary(t);
  const migrations = join(root, 'migrations');
  writeMigrations(migrations, ['001_a.sql', '001_b.sql']);
  const before = readFileSync(join(migrations, '001_a.sql'));
  const result = execute(['--directory', migrations], root);
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.inventory_status, 'BLOCKED');
  assert.deepEqual(readFileSync(join(migrations, '001_a.sql')), before);
});

test('CLI exits 0 for a complete source inventory but still denies database validation', t => {
  const root = temporary(t);
  writeMigrations(root, EXPECTED_PHASE9_FILES);
  const result = execute(['--directory', root], root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).database_validation.status, 'NOT_PERFORMED');
});

test('CLI exits 2 for incompatible modes and malformed input without a report', t => {
  const root = temporary(t);
  const input = join(root, 'tree.json');
  writeFileSync(input, '{broken');
  const incompatible = execute(['--tree', input, '--directory', root], root);
  assert.equal(incompatible.status, 2);
  assert.match(incompatible.stderr, /either --tree or --directory/);
  const malformed = execute(['--tree', input], root);
  assert.equal(malformed.status, 2);
  assert.equal(malformed.stdout, '');
});

test('CLI cannot overwrite source input or place reports into the audited directory', t => {
  const root = temporary(t);
  const input = join(root, 'tree.json');
  const content = JSON.stringify(tree(EXPECTED_PHASE9_FILES.map(name => blob(name))));
  writeFileSync(input, content);
  assert.equal(execute(['--tree', input, '--output', input], root).status, 2);
  assert.equal(readFileSync(input, 'utf8'), content);
  assert.equal(execute(['--directory', root, '--output', join(root, 'audit.json')], root).status, 2);
});

test('tree mode cannot add report or manifest files to the default migration directory', t => {
  const root = temporary(t);
  const input = join(root, 'tree.json');
  const migrationDirectory = join(root, 'supabase', 'migrations');
  mkdirSync(migrationDirectory, { recursive: true });
  writeFileSync(input, JSON.stringify(tree(EXPECTED_PHASE9_FILES.map(name => blob(name)))));
  for (const flag of ['--output', '--manifest']) {
    const target = join(migrationDirectory, `${flag.slice(2)}.sql`);
    const result = execute(['--tree', input, flag, target], root);
    assert.equal(result.status, 2, `${flag} must reject migration-directory output`);
    assert.match(result.stderr, /migration directory/);
    assert.throws(() => readFileSync(target), { code: 'ENOENT' });
  }
});

test('CLI creates separate JSON report and manifest and refuses existing outputs', t => {
  const root = temporary(t);
  const input = join(root, 'tree.json');
  const report = join(root, 'audit.json');
  const manifest = join(root, 'manifest.json');
  writeFileSync(input, JSON.stringify(tree(EXPECTED_PHASE9_FILES.map(name => blob(name)))));
  const args = ['--tree', input, '--output', report, '--manifest', manifest];
  assert.equal(execute(args, root).status, 0);
  assert.equal(JSON.parse(readFileSync(report)).inventory_status, 'INVENTORY_CHECKS_PASSED');
  assert.equal(JSON.parse(readFileSync(manifest)).file_count, 2);
  assert.equal(execute(args, root).status, 2);
});

test('CLI help does not imply migration execution', t => {
  const root = temporary(t);
  const result = execute(['--help'], root);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /No SQL is executed/);
});
