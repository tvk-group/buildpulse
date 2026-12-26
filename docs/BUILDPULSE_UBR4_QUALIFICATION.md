# UBR4 qualification checkpoint — 2026-12-06

Development branch only; no release authorization. Baseline a5c38f983ddde7294081646d2759a6ff36b0e711.

## Verified development evidence
- Source snapshot contains 87 page and 104 handler entries; page registry has 87 matching unique entries. This does not prove the complete current tracked tree or production route availability.
- Scheduler snapshot contains 14 jobs; all 14 have unverified target and owner. Never enable duplicate jobs. The structural scheduler checker does not independently authenticate reviewed flags, discover live jobs, validate leases, or authorize migration.
- New inventory validator rejects drift, duplicate routes, unsupported route syntax, invalid cron expressions and unverified scheduler entries. Diagnostic mode remains distinct from scheduler hold. Its cron subset is intentionally conservative.
- Translation policy detects changed literal signs, percent/per-mille and currency symbols and supported localized digits. Unsupported numeral forms route to human review. This is a heuristic, not a guarantee of factual equivalence: numeric word forms, unit words, sign whitespace, semantic associations and other locale conventions still require editorial review.
- Feed XML serialization removes forbidden XML 1.0 codepoints, preserves supplementary Unicode and escapes markup. RSS excludes malformed or credential-bearing source URLs, absent/invalid/future dates, and withheld records, returning no-store 503 on errors. HTTP source links remain supported for compatibility; these links are not fetched by the policy.

## Local regression evidence
Node 22.16.0, 71 passed, 0 failed, 0 skipped.
Command:
    node --experimental-transform-types --test scripts/check-migration-inventories.test.mjs scripts/translation-numeric-safety.test.mjs scripts/feed-xml-policy.test.mjs

Git blob identity (local tested files independently matched to GitHub):
- scripts/check-migration-inventories.mjs: 82b2d05cbcc74f55a3a5b3e34daf21c125a7adac
- scripts/check-migration-inventories.test.mjs: eaa02a1c6a8fdc9bdeb8928e9ccdd4412935b0d6
- src/lib/buildpulse/translation-release-policy.ts: e7146da694e9cc07c465c88e4beb8ee9c8428c75
- scripts/translation-numeric-safety.test.mjs: a99e1e340735908f443667e55229e575c26a16af
- src/lib/buildpulse/feed-xml-policy.ts: e4332effde80ea64572bd089c0d5f5dbe1fd25f2
- scripts/feed-xml-policy.test.mjs: 7524c3ed49bbc33c387fbfde1d352a6bc2cbb369

The new policy fixtures do not qualify the full Next.js build, RSS route runtime, PostgreSQL fixtures, dependency audit, or AWS/EnteleDATA integration.

## Operator holds
- GitHub CI job logs returned BlobNotFound; no original failure root cause proven.
- Desktop Commander previously reported monthly usage limit; do not retry against that restriction.
- Local GitHub cloning remains blocked by DNS failure.
- Keep PR #50 draft until application, SQL, security and toolchain qualification passes.
- Preserve database and storage before provider retirement. No provider cutover, scheduler activation, live SQL writes or DNS modification authorized or performed.
