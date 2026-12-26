# EnteleDATA backend contract

Supersedes any prior proposal to retain Supabase permanently. AWS hosts BuildPulse; EnteleDATA is the target backend. Railway and Supabase are transitional. Do not remove existing services until parity and rollback are verified.

Required capabilities: PostgreSQL schemas, extensions, transactions, RPC semantics, RLS, identity and session lifecycle, service identity, storage and signed URLs, realtime, queues, scheduler leases, Edge Function replacement, audit, backup and restore. Preserve all editorial, subscriber, advertising, payment and agent records. Reconcile every function integration against the current edge inventory and live metadata; verify rather than assume count.

Migration sequence: inventory; versioned capability contract; staging export and restore; identity compatibility; storage checksum comparison; queue drain and lease reconciliation; shadow read comparison; sandbox payment and editorial tests; approved write freeze and final delta; cutover; rollback window; retirement.

Never silently fall back between providers on writes. No dual writes without explicit idempotency and reconciliation. No secrets in source. EnteleDATA API endpoints and SDK are unverified; do not invent them. Existing AWS standalone container work must be reconciled before merging the migration branch.
