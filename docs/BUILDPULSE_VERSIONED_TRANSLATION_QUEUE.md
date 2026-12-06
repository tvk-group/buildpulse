# BuildPulse versioned full-article translation queue

Status: engineering candidate only. No production activation, AWS deployment, or EnteleDATA migration is implied.

## Isolated acceptance
1. Restore an authorized disposable PostgreSQL environment with the appropriate service roles, then qualify candidates full-translation-01 through 05 in order. Do not place these candidates in automatic production migrations yet.
2. Run migration/enteledata/tests/full-translation-queue-rehearsal.sql only against a fresh disposable database named buildpulse_translation_test_*. The script rejects existing BuildPulse tables. It covers sequential queue semantics, role grants, retries, stale revisions, prior decisions and audit receipts. Run additional multi-session concurrency, lock contention, timeout and crash recovery tests separately.
3. Run npm run test:translation-queue and the full build/typecheck/security suite. The three queue policy modules and 31 regression cases passed an offline Node/TypeScript run; PostgreSQL integration remains unexecuted.
4. Verify the approved EnteleDATA compatibility surface, service roles, RPC grants, storage and backup/restore. Keep existing Supabase and Railway production intact until verified cutover. No Vercel configuration.
5. In staging only, configure BUILDPULSE_VERSIONED_TRANSLATION_QUEUE=1. Set BUILDPULSE_AUTO_PUBLISH_TRANSLATIONS=0 initially. Supply runtime credentials through the approved secret store.
6. The external scheduler must call POST /api/cron/buildpulse-translation-queue?mode=scan and POST /api/cron/buildpulse-translation-queue?mode=work with the authorized scheduler bearer credential. Do not put the credential in URLs or logs. Scan fanout is bounded to 20 articles per invocation and advances a persisted keyset cursor. Each work request claims one job. Initial worker concurrency and frequency must be measured against AI quotas and cost limits, not assumed. The legacy full-localize scheduler rejects calls in queue mode.
7. Prove 25-language fanout, restart recovery, exact revision display, successful provider calls and human review for failed quality gates. Qualify actual language accuracy, numeric fidelity and independent editorial policy before enabling automatic publication. The implementation's second-pass model check does not guarantee factual equivalence.
8. Configure approved AWS scheduler/worker services only after staging acceptance. Do not enable duplicate schedulers or make production cutover without approval.

## Remaining integration limits
- Versioned translation reader is connected to story detail pages; legacy news-list and local-feed APIs still need equivalent versioned title/summary selection. Local story links now lead to internal reading pages.
- Original reporting still requires sufficient evidence and an approved publication revision. Original-article correction regeneration, licensed full-content adapters, persistent reporting queue and a complete editorial review UI remain open.
- The queue retries a whole article translation after a failed attempt; per-segment checkpoint/resume is not yet implemented.
- Previous approved legacy translations are preserved in the legacy table. In queue mode the reader intentionally falls back to original reporting unless an approved current version exists; migration/import of historical approvals needs qualification.
- The complete Next.js build and production runtime have not been verified; dependency lockfile is still missing.

Use the source tree and tested Git blob identities as evidence, not a claim of production readiness.
