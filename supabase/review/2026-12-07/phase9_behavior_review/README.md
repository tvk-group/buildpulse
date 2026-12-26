# Phase 9 behavior review — 7 December 2026

Scope: source-based regression tests for BuildPulse deletion and message trigger migrations, and the ENM purchase ownership policy. No production write or account deletion worker is run.

## Evidence availability

- Both BuildPulse and ENM live catalog reads failed with `Database is possibly not accessible at the moment`.
- BuildPulse source fetched from current default branch, commit `bbd3bb2b2e0c42e36764ea1846f281bb831213d7`.
- Message trigger fetched from PR 38 exact head `e9be1bf01604d69b86d71a27844a34221acbd1a9`, still open.
- ENM PR 33 is merged as `77c1ff2fc432a4a2b9b2e216d67cdfb11063f25e`; the ownership policy is present in the repository.
- Files under `source/` are the retrieved definitions. The deletion processor source is retained for review only and must never be loaded or executed by these tests.
- All nine archived source files were verified byte-for-byte against their returned Git blob IDs using Git's `blob <byte-length>\0<bytes>` SHA-1 format. Extra terminal newlines introduced during initial archival were removed only when that removal matched the exact expected blob ID.

## Test boundaries

The local harness loads the exact recovered deletion table and guard migrations, original message table and crypto columns, and exact message guard. Supabase Auth is represented by minimal `auth.users`, `auth.uid()` and `auth.jwt()` fixtures. Roles and explicit local grants model browser permission independently of the separate membership review. Message RLS is intentionally a minimal sender rule: the other review owns the full membership/RPC policy graph.

The ENM test tables are a minimal policy model, because its complete live schema could not be read and its repository only contains the Phase 9 policy migration. Tests can establish owner/round/pending/null checks in that policy, not certify the rest of the purchase workflow.

Use only the disposable local database selected by `PHASE9_TEST_DSN`. The DSN must explicitly name a local socket directory or loopback literal, fixture database and owner; service profiles, host-address overrides and implicit host discovery are refused before connecting. The connected server must confirm a local address and the exact named database. Database names are limited to `phase9_regression` / `phase9_regression_<lowercase suffix>`. Connection-service and password-file fallbacks are disabled. Do not pass a forwarded/tunneled connection or production credentials.

The harness also requires `PHASE9_ALLOW_RESET=local-fixtures-only`. It drops/recreates fixture objects inside that disposable database. Existing authenticated/anon roles with SUPERUSER or BYPASSRLS fail preflight before schema reset; the harness never alters those existing role properties. Every browser transaction verifies effective `authenticated` identity, absence of bypass attributes, and `row_security_active()` for all three tested RLS tables. Tests therefore cannot silently pass by running browser assertions as the setup administrator or as a table owner that bypasses RLS.

Connection, statement and lock waits have limits. The script does not create a server, discover credentials or call a remote Supabase write endpoint. The full account deletion processor is retained only as a reviewed source reference and is absent from the fixture load list; it must not be packaged as a runnable migration.

## Execution status

**All 25 database tests are UNEXECUTED.** Python syntax compilation succeeded. No local PostgreSQL executable or Python PostgreSQL driver was available, package acquisition was unavailable, and the alternative executor could not be used. Syntax compilation is not database behavioral verification.

The 25 prepared cases consist of 9 deletion tests, 12 message tests, and 4 ENM policy tests. Among the message tests, one is an expected defect reproduction of the original repeatable-read behavior, and three exercise a proposed guard. A passing expected-reproduction test would establish a defect rather than a passing security property; no such runtime result exists yet.

Run after providing a disposable local PostgreSQL database and either psycopg 3 or psycopg2:

```bash
PHASE9_ALLOW_RESET=local-fixtures-only \
PHASE9_TEST_DSN='host=/absolute/local/postgres/socket dbname=phase9_regression user=local_fixture_owner' \
python3 test_phase9.py
```

The user must have schema creation privileges in the disposable database. If the local cluster does not already have the three test roles, its fixture owner must be able to create them. Database creation is intentionally an external, explicit step. No password is embedded in this example.

## Candidate and review findings

`proposed/message_repeatable_read_guard.sql` is a **proposed, unexecuted local review candidate**, not a deployment migration. It adds a fail-closed rejection of authenticated message insertion under REPEATABLE READ. Normal READ COMMITTED calls and the existing trusted worker bypass are left unchanged. It requires confirming the baseline reproduction and checking whether any legitimate callers require REPEATABLE READ before adoption. It does not alter the function's existing JWT-role bypass design or claim SERIALIZABLE behavior was tested.

The source-based deletion state machine stamps request time and a new seven-day window on insert/restart, preserves the original window on cancellation, and rejects identity and invalid status edits. Nevertheless, RLS can legitimately result in zero affected rows when a worker has already moved a request to processing/completed. The current HTTP route returns success solely from the absence of a database error, so it can report cancellation when no row changed. Root is handling the corresponding route fix.

The current message route maps all insert failures to 403, including the trigger's `message_rate_limited` exception. It should return a rate-limit response for this exact database condition. Root is handling this API-level change.

PostgreSQL references:

- https://www.postgresql.org/docs/17/xfunc-volatility.html
- https://www.postgresql.org/docs/18/transaction-iso.html
- https://www.postgresql.org/docs/18/applevel-consistency.html

The advisory lock serializes execution, but a repeatable-read transaction retains its earlier snapshot. Whether this permits an extra message is tested explicitly; it must not be inferred from the existence of the lock alone.
