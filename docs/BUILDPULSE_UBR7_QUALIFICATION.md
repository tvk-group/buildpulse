# BuildPulse UBR7 qualification checkpoint

Baseline: a4ee71264dfc262747e309c2eba903f8731d2edc (UBR6). Development review only.

## Database chronology
Application-side queue snapshot checks and correction chronology previously used Date.parse(), which drops sub-millisecond precision. Shared databaseInstant/sameDatabaseInstant preserve PostgreSQL microseconds, explicit offsets and valid Gregorian dates, rejecting malformed or ambiguous values. BigInt constructor syntax retains the repository ES2017 TypeScript target. Reporting, translation, correction and article release policies use the shared implementation. Existing version-1 article revision hashing is unchanged. Corrected content now requires valid publication and correction timestamps and is withheld if the correction is later than publication.

Compatibility boundary: accepted timestamp representations are four-digit AD years, explicit UTC or numeric offsets, seconds, and up to six fractional digits. Date-only, timezone-free, malformed and unsupported representations fail closed. Database-side atomic snapshot/lease validation remains authoritative; this application-side precision guard is not proof of database concurrency safety.

## Workforce JSON admission
The article release, versioned localization review and agent approval POST endpoints now use the existing bounded UTF-8 reader via a shared policy after existing authorization/feature checks. Limits: 16 KiB and five seconds. Explicit application/json and identity content encoding required; malformed JSON, unsupported media, oversized and interrupted bodies return sanitized 400, 415, 413 and 408 respectively. Existing editorial and agent clients were inspected and send application/json. No authorization rule, approval state, publication decision or database content was changed. Browser and endpoint-level runtime testing remain outstanding.

## Verification
The isolated runner scripts/test-database-time.mjs compiled the relevant source with strict TypeScript at ES2017, then executed 79 tests: 23 timestamp parser, 22 queue/correction integration, 13 release revision, 21 workforce JSON. All passed, zero failed or skipped. The local runner used the installed Node type definitions; the complete repository dependency installation and Next.js build were not executed. The new suite is registered in test:offline-migration.

Locally verified source/test blobs:
- src/lib/buildpulse/database-time-policy.ts: 3943da63d13891a4bc1310dae0af551b137ca7d0
- src/lib/buildpulse/reporting-job-contract.ts: 800d3918f3692ed20de3a34f499a0f6f20fceb34
- src/lib/buildpulse/translation-job-contract.ts: 7eb5e5b3c6bb201ec3ad74eaca5cdf13c6e68c19
- src/lib/buildpulse/correction-policy.ts: 49fdc942e4e2bf5c412c70b6fba6ef6fe6801ef3
- src/lib/buildpulse/article-revision.ts: f0f8a9baf78854b64729e003daeed0cf52b909dd
- src/lib/buildpulse/workforce-json-policy.ts: c0909eab14a485568ec84d7e3df8a0dd129d1715
- scripts/database-time-policy.test.mjs: a9b609779c32127a42b924607ac4258a18013a1a
- scripts/database-time-integration.test.cjs: 3af78842cf0669027c9d5f627053a3979a6ef08b
- scripts/article-revision-time.test.cjs: 25d77e3e8f62c584753ad3b4cacc120118aba1bf
- scripts/workforce-json-policy.test.cjs: 0b01df2e70f91b7065932b01157adb7b57026168
- scripts/test-database-time.mjs: 80fc2fec9bad3611ea5528befc7a34902f1d0982

Code-bearing revision f149fbc84737864c9e3672e78f0242ebf89dc05b: all four GitHub qualification workflows failed (application 47703645691, SQL 47703645677, dependency audit 47703645679, toolchain 47703645685). Application job log retrieval returned BlobNotFound. Local Git clone DNS failed; psql was not available. No production deployment, live database/scheduler modification, DNS changes or provider retirement. Keep PR #50 draft until independent release qualification is complete.
