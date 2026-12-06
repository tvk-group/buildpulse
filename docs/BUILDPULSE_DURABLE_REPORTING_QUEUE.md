# Durable original reporting — staging acceptance

Status: candidate, not production deployed. AWS target, EnteleDATA target, sovereign Git canonical after verification. GitHub retains copies. Do not configure Vercel.

## Dependency order and isolated rehearsal
1. Restore a disposable PostgreSQL 14+ database with the approved schema and service identity. Qualify story-correction-history.sql before reporting-01 through reporting-05.
2. Run migration/enteledata/tests/reporting-queue-rehearsal.sql against a fresh database named buildpulse_reporting_test_*. Its fixture covers persistent scan, deduplication, leases, retry cap, correction archive and metrics. It has not been executed in this session. Verify multi-session concurrency, process loss, restore, RLS and actual service-role calls separately.
3. Run npm run test:reporting-queue and npm run test:editorial-index. Offline qualification on Node 22.16.0 and TypeScript 5.8.3 passed 20 and 23 tests respectively. Compare Git blobs to the tested files. No SQL or provider calls are implied by these tests.
4. Generate a trusted dependency lockfile in the authorized build environment and perform full typecheck, lint, build, security and browser/API acceptance.
5. In staging only, set BUILDPULSE_REPORTING_QUEUE=1 after the schema is qualified. Enable correction history only after its separate acceptance. POST /api/cron/buildpulse-reporting-queue?mode=scan advances up to 30 verified story IDs; mode=work claims one job. Use the approved scheduler bearer secret from runtime secret storage, never a query parameter or log.
6. Coordinate retirement of the old story enrichment worker and legacy reporting scheduler only at verified cutover. The legacy Next reporting endpoint rejects calls in durable mode, but the existing Supabase Edge enrichment worker does not use that flag. Do not disable it in production without an approved migration plan.
7. Measure queue age, actual provider latency, costs and review outcomes; start with bounded concurrency. A completed reporting job is a draft in review, not a published article.
8. Release qualified articles through the editorial publication workspace and verify translation queue fanout. Automatic original publication is not yet implemented. Automatic machine translation release remains opt-in and requires independent quality validation.

## Open conditions
The reporting job snapshot covers verified story text, prior article identity/state/timestamps, and primary/contradicting evidence admission. Evidence adapter coverage remains limited to existing verified factual summaries. Terminal failed/skipped/superseded jobs are retained; explicit operator requeue policy and per-segment checkpointing remain open. No bulk approval, unlicensed full-source copying, live migration, provider retirement, production release, or actual AWS resource creation was performed. Existing 25-language translation candidates require isolated SQL integration tests.
