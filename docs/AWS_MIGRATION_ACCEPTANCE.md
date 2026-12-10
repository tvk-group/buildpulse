# BuildPulse AWS and EnteleDATA acceptance

AWS target hosting; EnteleDATA target backend; Railway and Supabase transitional only. Sovereign Git becomes canonical after verification; GitHub retains copies. No Vercel deployments.

## Acceptance gates
1. Inventory services and DNS.
2. Verify sovereign Git and mirror parity.
3. Reconcile existing AWS container work.
4. Build and scan immutable images.
5. Verify IAM and secret references.
6. Verify TLS and networking.
7. Inventory database schemas, extensions, migrations and RPCs.
8. Verify EnteleDATA database compatibility.
9. Verify identity migration and session policy.
10. Verify RLS and service-role isolation.
11. Verify object storage and signed URLs.
12. Verify every Edge Function replacement against the current edge inventory and independently qualified runtime evidence.
13. Verify queues and scheduler leases.
14. Verify agent actions and audit evidence.
15. Verify editorial ingestion and publication.
16. Verify localization.
17. Verify email and notifications.
18. Verify payment adapters in sandbox.
19. Verify entitlements and financial reconciliation.
20. Verify advertising and marketplace.
21. Verify social and moderation.
22. Verify observability and cost controls.
23. Verify backup, restore and migration parity.
24. Approve cutover and rollback.
25. Retire transitional infrastructure only after acceptance.

No gate is complete without evidence. No live cutover is authorized by this document.
