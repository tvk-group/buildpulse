# BuildPulse AWS migration acceptance

Target architecture proposal: ECS Fargate + ECR + ALB, Secrets Manager, CloudWatch, EventBridge Scheduler; retain Supabase until a separately tested data migration is approved. Railway remains the fallback. No Vercel deployments.

## Acceptance gates
1. Inventory current services, DNS, jobs and integrations.
2. Confirm canonical self-hosted Git remote and read-only GitHub mirror policy.
3. Verify branch and commit parity.
4. Build reproducible OCI image from lockfile.
5. Scan dependencies and image.
6. Provision least-privilege execution and task roles.
7. Configure secret references without embedding credentials.
8. Verify private network and outbound provider access.
9. Verify TLS and load balancer health.
10. Verify public pages and navigation.
11. Verify authentication and workforce access.
12. Verify Supabase connectivity and RLS.
13. Verify agent scheduling and idempotency.
14. Verify typed agent actions and audit evidence.
15. Verify editorial ingestion and publication gates.
16. Verify localization.
17. Verify email and notifications in test mode.
18. Verify payment adapters using sandbox fixtures.
19. Verify subscription entitlement reconciliation.
20. Verify advertising and marketplace.
21. Verify social and moderation.
22. Verify logging, alarms and cost limits.
23. Verify backup and restore.
24. Approve DNS cutover and rollback plan.
25. Retire obsolete hosting only after acceptance.

All gates remain unverified until evidence is attached. No production cutover is authorized by this document.
