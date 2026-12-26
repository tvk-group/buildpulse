# Supabase Phase 10 review and acceptance packet

**Date:** 7 December 2026, Europe/Istanbul. **State:** development review; production HOLD.

This packet accompanies fixes to three BuildPulse request handlers and an offline
migration-inventory audit. It is based on candidate commit
`eb85642dec105b36e53ff8ad3403aca3a5b5f2a3` on
`work/aws-migration-full-edition`. It does not modify historical migrations, mark
PRs 37/38 merged, resume Supabase, or promote the AWS/EnteleDATA candidate.

## Executed validation versus pending validation

- The request-handler suite executes 41 tests against the actual route modules,
  with Next adapters and Supabase query clients replaced by explicit doubles.
  The same suite against the original source fails 24 cases and passes 17.
- The migration inventory has its own executable Node tests. Its actual source
  audit is BLOCKED: 215 files, 184 unique prefixes, 24 duplicate prefixes across
  55 files, and two absent Phase 9 migrations. Exit 1 is the correct result.
- The candidate's existing lockfile checker validates the unchanged dependency
  declarations and 505 dependency records. New package scripts do not alter
  dependency versions or build requirements.
- Membership tests: **42 prepared, zero database executions**.
- Phase 9 tests: **25 prepared, zero database executions**.
- Python parsing/compilation, archived source-byte hashes and fixture CLI guards
  were checked. They are not SQL syntax or PostgreSQL behavior validation.

No full Next.js typecheck/build, signed-in browser flow, PostgREST integration,
database concurrency test, hosted CI acceptance or production deployment is
asserted by this packet.

## Handler changes

Account-deletion requests use the owner and observed old status as update
conditions and inspect the returned row. A zero-row update returns HTTP 409.
Pending requests remain idempotent; the response uses the database's recorded
deadline. Restart/cancellation timestamps come from the existing timing guard.

Public social interaction reads first require a published/public parent. Both
child queries repeat parent visibility through an inner relationship, protecting
the read if visibility changes after that first lookup. Profile enrichment is
limited to discoverable authors. Query errors return sanitized HTTP 503 responses
without partial data. Reactions no longer fetch unused voter IDs.

Message intake rejects nonstring ciphertext metadata and coerced, fractional or
out-of-range key versions. The specific database rate-limit rejection returns
429 with Retry-After; payload errors return 400. Serialization, deadlock and lock
failures return a retryable 503 without automatically repeating an insert.

## SQL review candidates: not deployment migrations

`membership_review/` contains exact source snapshots, a metadata-only preflight,
42 role/RLS cases and a guarded draft repair. It grants authenticated EXECUTE only
on four reviewed private helpers required by invoker wrappers/RLS, retaining
public wrappers as invokers. It rejects multidimensional handle arrays and uses
cardinality for their size. Function-body fingerprints and owner/search-path
checks stop the draft on unexpected source drift. No broad table/schema grant is
added. The API's private-schema exclusion must still be verified independently.

`phase9_behavior_review/` contains 25 prepared deletion, message and ENM policy
tests. Its REPEATABLE READ stale-snapshot case is an expected defect reproducer,
not a demonstrated production finding. The proposed guard rejects authenticated
message inserts at that isolation level; adoption requires native reproduction
and caller compatibility review. Existing READ COMMITTED/worker behavior is
covered by prepared cases, with no runtime pass claimed.

The retained historical deletion-worker source is review evidence only and is
not loaded by either harness. No test calls the account-deletion worker.

## Run the offline checks

```sh
npm run test:security-handlers
npm run test:migration-inventory
npm run check:lockfile
npm run check:migration-inventory
```

The last command is expected to exit 1 on this historical source. Do not silence
it, rename applied migrations, or change database migration history to obtain a
green result. Compare an authorized protected history export before reconciling
duplicate versions or the two pending source migrations.

## Native PostgreSQL acceptance

Use an approved disposable PostgreSQL 17 cluster, explicit local socket/loopback,
synthetic identities and dedicated fixture databases. Never point these scripts
at a hosted project, a production database, or a tunnel. The membership harness
requires an empty `tvk_test_*` database, `psql`, and explicit fixture consent. The
Phase 9 harness requires psycopg/psycopg2 and resets schemas only in an explicitly
authorized `phase9_regression*` database. Both reject browser roles that bypass
RLS and assert effective browser roles during tests.

```sh
python3 supabase/review/2026-12-07/membership_review/run_regression.py \
  --host /path/to/local/socket --user postgres \
  --database tvk_test_membership --allow-local-fixtures
```

For Phase 9, set `PHASE9_TEST_DSN` with explicit local host, database and fixture
owner, and set `PHASE9_ALLOW_RESET=local-fixtures-only`, then run
`python3 supabase/review/2026-12-07/phase9_behavior_review/test_phase9.py`.
The harness documentation defines the remaining connection constraints.

## Promotion gates

1. Obtain protected schema/history exports and verify the intended target. Current
   hosted inventory has 18 inactive projects, one assessed active project, and two
   historical project IDs absent from the visible accounts.
2. Run all 67 database cases on the approved isolated runner. Record actual
   failures and fix them; do not replace execution with catalog flags.
3. Resolve historical migration ordering against the protected history export;
   verify a clean restore/replay separately from selected fixture execution.
4. Run `preflight-readonly.sql` on the approved target. Confirm deletion timing
   and restart policies, private helper grants/exposure, and both comment/reaction
   foreign keys. The reactions relationship is not proven by current source.
5. Verify PostgREST relationship discovery and allowed/denied public interaction
   reads. A missing relationship fails closed with 503 and can affect availability.
6. Run full typecheck/build and signed-in browser acceptance, including account
   request/cancel/restart, messaging, and unrelated-user access denial.
7. Reassess historical Auth warnings, SOVRA/PokerTact RPC abuse tests, the WebKRON
   blocked default-ACL change, and EnteleKRON's mirrored service access.
8. Obtain the separately required production promotion/cutover authorization.

The application and SQL candidates stay in review until these gates are evidenced.
