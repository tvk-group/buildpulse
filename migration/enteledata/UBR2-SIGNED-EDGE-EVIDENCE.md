# Signed edge-function migration evidence (UBR2)

Status: development candidate; not release authorization. The canonical cutover command is `npm run check:edge-cutover`. The inventory-only command remains a diagnostic and is never a release gate.

## Trust and evidence boundary

The approved independent qualification runner must produce an evidence JSON file and raw 64-byte Ed25519 signature over the exact JSON bytes. The release operator provisions an independently approved public key outside the checkout, using a controlled execution environment. Never commit a signing private key, production data, credentials, or synthetic evidence that claims real parity.

Required environment variables (absolute paths outside the checkout):

- BUILDPULSE_EDGE_EVIDENCE_FILE: evidence JSON
- BUILDPULSE_EDGE_SIGNATURE_FILE: detached raw signature
- BUILDPULSE_EDGE_TRUSTED_KEY_FILE: approved Ed25519 PEM public key
- BUILDPULSE_EDGE_TARGET: staging or production

The evidence object has schemaVersion 1, purpose buildpulse-edge-parity, revision (exact 40-character Git HEAD), target, inventorySha256 (SHA-256 of exact inventory file bytes), issuedAt and expiresAt (canonical UTC ISO timestamps, validity at most 24 hours), and functions (exactly one row per inventory function).

Each row contains slug, version, disposition, verifyJwt, legacyBundleSha256, sourceSha256, targetArtifactSha256, testReportSha256 and result (pass). The legacy identity and source bytes must match the reviewed inventory and checkout. Each function must already be marked runtimeParityVerified in the reviewed inventory. Staging evidence cannot satisfy a production check.

## Qualification procedure

1. Run independent source inventory and actual old/new runtime parity tests, including unauthorized requests, error contracts, JWT behavior, retries, idempotency and retired endpoint behavior.
2. Store the reports and target artifacts in controlled evidence storage, record their digests, and independently verify that the digests match the release candidate.
3. Attest only the exact clean checkout revision and intended environment using the approved signer. Keep the signature and evidence outside the checkout.
4. Run `npm run check:edge-inventory`, `npm run test:edge-cutover-evidence` and `npm run check:edge-cutover`. A missing signature or invalid binding must block.
5. Separately confirm deployment artifact identity, runner identity/key custody, freshness/revocation policy, production authorization, rollback and all other migration gates. Do not use a passing signature check as a substitute for any of these controls.

The verifier validates an attestation, not the independent report contents or deployed target artifact itself. It does not manage trusted key issuance, revocation, authorization, replay prevention during its validity window, or cloud deployment. Its Git checkout inspection assumes a controlled ordinary checkout and trusted Git configuration. No production parity is asserted by these tests. Fixtures create ephemeral keys and synthetic artifacts only.

## Local tests

```sh
node --test scripts/edge-cutover-evidence.test.mjs scripts/edge-cutover-cli.test.mjs
```

31 isolated tests exercise positive and negative paths, including the original inventory CLI, clean Git checkout, missing signature, invalid target, expiry, digest mismatch and source substitution. Full application builds, isolated SQL fixtures, cloud qualification and integration with EnteleDATA remain separate.
