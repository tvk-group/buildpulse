# BuildPulse UBR6 qualification checkpoint

Baseline: 308746b55caf3d025969e320397d24587b880eae (UBR5). Development review only.

## Database migration repair
The snapshot functions in full-translation-02-enqueue.sql and reporting-02-scan.sql contained a lone dollar sign at the SQL function body opener. Restored the required double-dollar delimiter in each file, preserving all other SQL. The corrected blobs are 7258ca7284654d1da6f3e8db3b1d5a7edc78f9e6 and 77c7c5e65d2a402d2efe800f266304552e28efdc respectively.

A targeted lexical scan of the 21 candidate SQL files and six rehearsal files at revision 8c7220dbe73c3e297274d50394e03c94298e8533 found no remaining errors of the checked kinds. This is not full SQL grammar or PL/pgSQL validation. A PostgreSQL server/psql is unavailable locally; the isolated fixtures have not been executed in this session. The original CI failure cause is not proven because the job logs returned BlobNotFound.

The new SQL preflight is wired into isolated SQL CI and offline regression. It recognizes strings, identifiers, comments, numeric parameters and tagged/anonymous dollar quotes. Run npm run test:migration-sql and npm run check:migration-sql.

## Queue scheduler boundary
Reporting and full translation queue endpoints share a bearer authorization, mode parser and bounded scan receipt policy. Secrets must be printable ASCII with no internal whitespace, 16–4089 characters after trimming; verify compatible existing configuration before deployment. No secret was inspected or changed. Duplicate/invalid modes return 400. Receipt validation checks integer limits, fanout, cycle completion and returns only known fields. Reporting permits 30 scanned stories and at most one job per story; translation permits 20 scanned stories and at most 25 jobs per story, matching the current candidate SQL. Failed or thrown scan operations return a sanitized 503; do not assume no database mutation occurred or retry blindly.

## Local verification
Node 22.16.0: combined run of 48 tests, 48 passed, 0 failed. SQL lexical fixtures 23, queue scheduler fixtures 25. Strict isolated TypeScript check of queue-scheduler-policy.ts passed using the installed ts-node Node type definitions. The full application and actual endpoints were not executed. Verified tested Git blob identities:
- scripts/check-migration-sql.mjs f803a584458ece8c08665704c3166c7c3c69d0e6
- scripts/check-migration-sql.test.mjs e57eb1e630eacc0a6009a186c423c9f747935f4e
- src/lib/buildpulse/queue-scheduler-policy.ts b1099603e254e83473f3b207f08e691eb8593c15
- scripts/queue-scheduler-policy.test.mjs c2983a96b438dcb073dbbac349e9323dcc6501b1

The existing checkout and setup-node action pins resolve to commits in their official repositories. No new action version was selected. Latest code-bearing revision still shows failures for application, SQL, dependency audit and security integrity workflows. Keep PR #50 draft. Do not activate schedules, migrate production data, change DNS, retire providers or deploy without qualification and authorization.
