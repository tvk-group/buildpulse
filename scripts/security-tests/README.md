# BuildPulse request-level security regressions

Run from the repository root with Node 24 (verified with 24.22.3):

```sh
node --experimental-vm-modules --test --test-reporter=tap scripts/security-tests/*.test.mjs
```

The tests execute the actual three TypeScript route modules after Node's native
type stripping. They replace Next response/cookie adapters and Supabase clients
with explicit, query-recording test doubles. Every unexpected query fails.
There are no network calls, test accounts, credentials, or production mutations.

These are handler and query-construction regressions. They do **not** emulate
PostgreSQL, verify RLS, execute PostgREST relationships, run the Next application,
or establish deployment readiness. Full type checking and a production build
remain separate gates.

## Coverage

- Deletion: authentication, explicit confirmation, lookup failure, idempotency,
  processing/completed rejection, database-returned deadlines, owner/status
  compare-and-set, zero affected rows, uniqueness races, cancellation and errors.
- Interactions: public parent eligibility before child reads; parent visibility
  filters repeated inside both child queries; failure without partial data;
  discoverable author profiles; response fields, aggregation and empty states.
- Messaging: strict ciphertext metadata and integer key version validation;
  authenticated sender binding; authoritative timestamps; preflight and database
  rate errors; payload errors; transaction retries; bounded chronological reads.

## Integration gates

Before promotion, verify the deletion timing trigger and restart/SELECT policies
on the actual target. The deletion route intentionally delegates timestamps to
that database guard and returns the affected row's deadline.

The interaction route uses `post:buildpulse_social_posts!inner(...)`. Comments'
foreign key is in migration 105. The reviewed repository has no complete table
definition proving reactions' foreign key. Run the metadata-only preflight in
`supabase/review/2026-12-07/preflight-readonly.sql`, verify PostgREST relationship
resolution, and test hidden/draft/private posts through the actual API. A missing
relationship returns HTTP 503; it never falls back to an unrestricted service read.

The existing reaction-count API can still be capped by the target's maximum-row
setting. Exact high-volume aggregate counts are outside this patch.

Database regression candidates are in `supabase/review/2026-12-07`; their status
is prepared/unexecuted until native PostgreSQL results are attached.
