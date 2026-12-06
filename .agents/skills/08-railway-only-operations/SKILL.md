---
name: tvk-cloud-migration-operations
description: AWS target, transitional Railway, sovereign Git and verified cutover
---
# Deployment policy
- AWS is the target. Railway remains transitional until verified cutover. No new Vercel deployment or configuration.
- Self-hosted Git is the intended canonical source; GitHub retains synchronized copies. Verify remote identity and revision before writing.
- Prefer approved TVK ecosystem services when compatible; document interfaces and fallback paths.
- Build immutable images, use least-privilege IAM and managed secret references, and verify health, migrations, scheduled jobs and rollback before cutover.
- Do not remove live services, DNS or data until replacement acceptance and explicit cutover approval.
- Never treat a commit or build as proof of runtime health.
