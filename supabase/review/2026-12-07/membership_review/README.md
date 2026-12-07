# BuildPulse membership and private RPC review

Review date: 7 December 2026 (Europe/Istanbul). This packet is a **draft for review**, outside the automatic migration directory. No hosted database was changed or resumed. The migration hold remains in force.

## What was verified

- Supabase `get_project` returned BuildPulse (`jdgddwutqypxxvfvkypw`) as `INACTIVE`, PostgreSQL `17.12.0.000`.
- A catalog-only SQL request returned `Database is possibly not accessible at the moment`. Current live grants, policies, and API exposure therefore remain unverified.
- GitHub source was read directly. All 12 archived source files were byte-verified using Git blob SHA-1 against the reviewed AWS candidate commit `eb85642dec105b36e53ff8ad3403aca3a5b5f2a3`; the manifest uses pinned candidate URLs. The three critical files below also match the fetched default-branch versions. Initial archive copies contained an additional terminal newline; that was corrected from API content, and all seven function-body fingerprints were rechecked afterward.
- The Python regression harness parses and compiles. **All 42 PostgreSQL behavior cases are unexecuted.** No PostgreSQL executable or SQL parser is available in this environment. `validation-status.json` records that boundary.

| Source at reviewed candidate | Blob SHA |
| --- | --- |
| [Private authorization boundary](https://github.com/tvk-group/buildpulse/blob/eb85642dec105b36e53ff8ad3403aca3a5b5f2a3/supabase/migrations/130_social_private_authorization_boundary.sql) | `bac41666a4f5054afc09671cc56884cb8aecb250` |
| [Private helper EXECUTE revocation](https://github.com/tvk-group/buildpulse/blob/eb85642dec105b36e53ff8ad3403aca3a5b5f2a3/supabase/migrations/130_revoke_direct_private_helper_execution.sql) | `e95445634a5ce8726f0660260d2d4711f752a74d` |
| [Private session inventory boundary](https://github.com/tvk-group/buildpulse/blob/eb85642dec105b36e53ff8ad3403aca3a5b5f2a3/supabase/migrations/131_private_session_inventory_boundary.sql) | `a47458f699f34204a692fdcab956fdd8ea32e21a` |

## Findings

### 1. The historical private-helper revocations break the intended invocation chain

The public create-conversation, add-member, and session-inventory wrappers are `SECURITY INVOKER`. They call named private `SECURITY DEFINER` implementations. The membership RLS policies also call `private.buildpulse_social_member_role(uuid)`.

Granting EXECUTE on an invoker wrapper does not give its caller EXECUTE on a nested helper. A private helper being `SECURITY DEFINER` determines whose privileges apply **after** it is entered; it does not remove the entry permission check. The separate `130_revoke_direct_private_helper_execution.sql` removes the necessary authenticated EXECUTE privileges from all four helpers. Applied after the helper definitions, this configuration should return SQLSTATE `42501` for wrapper calls and membership-dependent reads. This conclusion follows from the checked source and documented PostgreSQL privilege semantics. It is **not a newly observed production failure**.

The source itself is contradictory: the private-boundary migrations explicitly grant these privileges, while the revocation file removes them. The earlier report's combination of "public wrapper executable" and "private helper not executable" cannot establish successful authenticated behavior.

Primary references:

- [PostgreSQL 17 CREATE FUNCTION: invoker/definer execution context](https://www.postgresql.org/docs/17/sql-createfunction.html)
- [Supabase function privileges, including RLS helpers](https://supabase.com/docs/guides/database/functions#function-privileges)
- [Supabase private membership helper pattern](https://supabase.com/docs/guides/database/postgres/row-level-security#avoid-recursive-policies)

### 2. Conversation member counting is dimension-sensitive

The reviewed create implementation calculates `array_length(p_member_handles, 1)` but iterates the entire array with `FOREACH`. PostgreSQL `text[]` can contain multiple dimensions. A one-row/two-column array has first-dimension length one while containing two handles. That input can satisfy the direct-conversation one-peer check while causing two peer insertions. Similarly, a one-row/51-column array can pass the 50-member creation bound.

The Next.js route filters handles into a flat array, but callers can use the public RPC directly, so route validation alone is insufficient. The expected defect is encoded as a before-repair test and rejection after repair. These tests have **not run**. The fix uses total cardinality and rejects multidimensional input. It also handles a null list as an empty list and rejects a null kind explicitly.

Primary references:

- [PostgreSQL 17 array functions: array_length, array_ndims, cardinality](https://www.postgresql.org/docs/17/functions-array.html)
- [PostgreSQL 17 FOREACH semantics](https://www.postgresql.org/docs/17/plpgsql-control-structures.html#PLPGSQL-FOREACH-ARRAY)

### 3. Migration replay is not established

The source directory contains 24 duplicate numeric migration-version groups. Version `130` has three files, including the revocation and private-boundary definitions; version `131` has three files, including the private session helper definition. The revocation sorts before both helper-definition files. Repository code search found the private session helper definition only in `131_private_session_inventory_boundary.sql` and its revoke only in the version-130 file.

A clean replay can therefore encounter undefined functions in addition to duplicate migration-version conflicts. This packet deliberately installs source fixtures in dependency order to test the feature boundary; it is **not** a claim that the complete migration history replays. Deployed migration IDs and history must be reconciled before any renaming or consolidation.

## Draft change and safeguards

`20261207090000_restore_social_helper_execution_draft.sql` is a proposed forward repair. It must remain outside `supabase/migrations` while the hold is active and until execution tests pass.

The draft restores authenticated EXECUTE on exactly four reviewed private functions. It adds no table privileges, no new schema privileges, and no grants on all functions. It keeps all public wrappers as invokers and keeps the private implementations' authorization checks. PUBLIC and anonymous EXECUTE are revoked for these four helpers. A final assertion also checks that all seven helper/wrapper entry points are executable by authenticated and not anonymous.

The preflight rejects absent helpers, unexpected function-body fingerprints, changed security mode, changed owner, changed volatility, missing empty search paths, missing existing authenticated private-schema USAGE, or authenticated CREATE in private. The body MD5 values are drift detectors, not cryptographic attestations. Both the old and repaired create body are accepted to permit idempotent replay.

Before any deployment, independently establish that `private` is absent from Data API exposed schemas. The read-only catalog file checks database-visible configuration, but a missing `pgrst.db_schemas` setting does not prove the schema is unexposed. The complete API configuration must be checked through the supported management surface.

## Portable regression harness

Files:

- `run_regression.py`: 42 behavior cases with explicit expected results or SQLSTATE/error checks.
- `fixture.sql` and `fixture-seed.sql`: synthetic auth users, sessions, social profiles, conversations, memberships, and ciphertext rows.
- `sources/`: exact reviewed source excerpts used by the isolated fixture.
- `catalog-readonly.sql`: live metadata preflight for a later authorized session.
- `validation-status.json`: current honest test status.

With an available local PostgreSQL 17 cluster and a new, empty database owned by `postgres`, run:

```bash
createdb -h 127.0.0.1 -p 5432 -U postgres tvk_test_membership
python3 run_regression.py --host 127.0.0.1 --port 5432 --user postgres --database tvk_test_membership --allow-local-fixtures
```

The runner requires explicit fixture-write consent. Hosts must be a loopback address literal or an existing absolute socket directory without libpq multi-host separators. Database names must match `tvk_test_[a-z0-9_]+`, ports must be single valid integers, and the owner must be `postgres`. It does not accept a production connection string. It clears inherited PostgreSQL connection configuration, disables password-file/service-file lookup and prompting, and bounds connections and subprocesses. The SQL fixture adds a second local-address/name guard, refuses existing auth/private namespaces, and rejects existing browser roles with superuser, BYPASSRLS, or inherited fixture-owner privileges. It does not alter existing role attributes. Every behavior transaction verifies the effective browser role and that RLS is active on all three social relations. Each behavior case rolls back its synthetic row changes; setup remains in the disposable database for inspection. Re-running the entire suite requires a different new empty database, or an independently authorized disposable database reset.

Coverage includes the source's intended baseline, the revoked-ACL failure state, public-wrapper behavior after repair, anonymous rejection, direct private-helper abuse, owner/moderator/member/nonmember authorization, session ownership, cross-conversation reads, sender spoofing, forbidden direct table writes, recipient message preferences, input dimensions, and repair replay.

This suite does not certify Auth JWT issuance, the Data API exposed-schema configuration, browser sessions, service routes, production data, or concurrent conversation creation. The count-then-insert conversation limiter still lacks serialization; that separate concurrency risk remains open. Membership creation bounds also do not establish a total conversation-size bound across subsequent invitations.

## Completion gate

1. Execute the 42 cases in an isolated PostgreSQL 17 runtime; resolve any failure.
2. Review and test complete migration replay separately, with the actual deployed history.
3. After the hold is lifted, collect current live metadata and API exposure configuration.
4. Reconcile definition or ACL drift; do not override a failed preflight to force deployment.
5. Obtain deployment authorization under the active project policy, then deploy and perform scoped authenticated smoke tests with synthetic accounts.

Until those gates are satisfied, the result is a reviewable repair packet and stronger verification coverage, not a deployed or production-verified fix.
