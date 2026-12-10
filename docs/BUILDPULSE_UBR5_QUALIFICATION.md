# BuildPulse UBR5 engineering qualification — 2026-12-06

Development only. Baseline: 5f14e31924f3f1d924ca33c8d12fd488658d9579 (UBR4). No production changes.

## Changes
- Bounded UTF-8 stream reader: byte and chunk limits, elapsed-time deadline, abort propagation, nonblocking cancellation and deterministic lock release.
- Public chat request body deadline: 10 seconds, status 408 for interrupted/deadline reads. Provider body deadline: 30 seconds and existing request-level abort signal. Existing 64 KiB chat and 2 MB response limits retained.
- Shared optional SOVRA telemetry: HTTPS only, no redirects, strict credential formatting, 3.5 second default deadline, nonblocking response cancellation. Existing learning consent gate retained. Destination ownership, network egress allowlisting and retention policies still require operator verification.
- Inference completion: explicit non-stop outcomes and function/tool calls rejected. Missing finish reasons retained for legacy provider compatibility; no live provider qualification claimed.
- Usage receipt validation: contradictory aliases, malformed values, zero totals and unsafe sums yield unknown totals so the existing reservation SQL charges conservatively. Positive total-only receipts remain supported; this is not proof of provider billing accuracy.
- Readiness policy: both provider configurations, 10 feature flags, three dependency relationships, all planned read probes, and deduplicated table/column checks. The route remains a table-access readiness probe, not RPC, RLS, auth or migration parity evidence.

## Verified local results
Node 22.16.0, TypeScript 5.8.3. 75 new regression tests passed: 28 bounded transport/telemetry, 22 compiled chat/provider/accounting integration, 25 readiness. Strict isolated TypeScript checks passed. No full Next.js application build or database execution was performed.

Tested source/test Git blob identities:
- src/lib/buildpulse/bounded-body-policy.ts d2279d94da107c31a29fb9d8baeaea3c7be097fb
- src/lib/buildpulse/telemetry-endpoint-policy.ts 71d192163805277fe80ae487efa9ba755f382e06
- src/lib/buildpulse/public-chat-policy.ts 21bab976c139d974d810270a1a1d7c87317e0c3b
- src/lib/buildpulse/ai-provider-transport-policy.ts 7f4e7eeeff3d218c0b1da938e44f3a6bb90654fc
- src/lib/buildpulse/ai-reservation-policy.ts 84234b927bd65203d333cef8c8a6840c8a7c29fe
- src/lib/buildpulse/readiness-policy.ts 12229d639feafd9cfdcd092d3f57f71810eca4b5
- scripts/ubr5-transport-safety.test.mjs f414cafa54cc13e1c13bcb87927801c3f5082b7a
- scripts/ubr5-ai-integration.test.cjs 1744218ab2c4997d3a95accd9a7c94b919a686cd
- scripts/ubr5-readiness.test.mjs ebdb275cbd996922a0a4fd8cd56ba372e5e8be22

Run the new native policy suites with npm run test:ubr5-transport and npm run test:readiness. Compiled integration tests are included in npm run test:ai-reservation; all new fixtures are included in npm run test:offline-migration.

## Remaining qualification
Full application runtime and provider acceptance, PostgreSQL fixture execution, GitHub CI, independent security audit, sovereign Git, EnteleDATA and AWS staging remain outstanding. Local GitHub clone DNS resolution failed again. Desktop Commander monthly usage restriction remains unretried. Keep PR #50 draft; do not change live DB, scheduler, provider, DNS or financial configuration. No production cutover or retirement authorized.
