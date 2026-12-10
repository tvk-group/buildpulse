# BuildPulse offline migration inventory

This Node.js standard-library tool inventories migration sources without contacting a database, fetching anything from the network, renaming migrations or executing SQL. It is intended to keep source-history reconciliation explicit during the current migration HOLD.

## Run

From the repository root:

```bash
node scripts/audit-migration-inventory.mjs --directory supabase/migrations
node --test tests/audit-migration-inventory.test.mjs
```

For a saved GitHub recursive tree response, or the combined `main`/`candidate` response used in this investigation:

```bash
node scripts/audit-migration-inventory.mjs --tree source_inventory.json --snapshot main --output migration-audit.json --manifest migration-manifest.json
```

Omit `--snapshot` when the input is one ordinary tree response. Output files must not already exist. The tool refuses to overwrite its input or to place reports inside a locally audited migration directory. Tested with Node.js 24.22.3; no npm dependencies are required.

## Exit status

| Exit | Meaning |
| --- | --- |
| 0 | Inventory checks passed; database replay and behavior remain unvalidated. |
| 1 | Source inventory blockers exist; a report was still produced. |
| 2 | Invalid arguments, malformed input or an I/O error prevented completion. |

The historical main and candidate snapshots both intentionally return exit **1**. Each contains 215 migrations, 24 duplicate version prefixes across 55 files, and lacks the two Phase9 source files below. Do not make CI green by suppressing these findings or automatically renaming applied migrations.

- `20261027174500_require_governed_social_membership_rpc.sql`
- `20261027175500_message_ingestion_admission_limits.sql`

## What is checked

The report validates filename shape, duplicate exact version prefixes, presence of the known Phase9 files, malformed repository paths, truncated tree responses, Git object identities, symlink entries and nested migration sources. Directory mode hashes raw bytes with SHA-256 and Git's blob framing; tree mode preserves the supplied Git blob hashes. Version strings are never converted to JavaScript numbers or silently normalized.

Manifest listing order is deterministic lexical filename order. That order is **not** a certified database execution sequence. `source_ref_sha` preserves the SHA supplied by the source response; it is intentionally not labeled a commit SHA or a tree-object SHA without independently resolving that distinction. The parent investigation has separately established the source response references for main and candidate.

Two known function-order observations are included only when the relevant source blobs match reviewed hashes. The historical `130_revoke_direct_private_helper_execution.sql` references social helpers declared in another version-130 file and a session helper declared in version 131. These are review warnings, not a complete dependency graph: the tool has not proved that no earlier definition existed, parsed dynamic SQL, read deployed migration history, or replayed the database. Changed source hashes explicitly invalidate that observation's source evidence.

Every report and manifest declares `database_validation: NOT_PERFORMED`. Even a clean inventory does not establish correct RLS, valid grants, successful schema replay, live deployment, export completeness or restoration readiness.

## Reconcile historical blockers

Preserve historical files while comparing the applied database migration-history ledger and protected schema exports against the pinned manifest. Resolve duplicate version identity and the missing Phase9 source changes in a separately reviewed reconciliation plan. Only after that plan is approved should a disposable PostgreSQL instance attempt full schema replay, followed by role-specific behavior tests. This tool does not perform those operations or assert their completion.
