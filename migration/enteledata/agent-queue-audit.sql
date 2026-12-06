-- Read-only diagnostics, intended for an authorized operator or isolated restoration.
-- No message payloads, credentials, email addresses or agent output are selected.
BEGIN READ ONLY;
SELECT a.code,a.autonomy_level,
       count(DISTINCT r.id) FILTER (WHERE r.status='awaiting_approval') AS waiting_runs,
       count(DISTINCT r.id) FILTER (WHERE r.status='approved') AS approved_unexecuted,
       count(DISTINCT r.id) FILTER (WHERE r.status='running') AS running_runs,
       count(p.id) FILTER (WHERE p.state='pending') AS pending_approvals
FROM public.buildpulse_agents a
LEFT JOIN public.buildpulse_agent_runs r ON r.agent_id=a.id
LEFT JOIN public.buildpulse_agent_approvals p ON p.run_id=r.id
WHERE a.enabled GROUP BY a.code,a.autonomy_level ORDER BY pending_approvals DESC,a.code;

SELECT count(*) FILTER (WHERE enabled) AS enabled_schedules,
       count(*) FILTER (WHERE claimed_at IS NOT NULL AND claimed_at<now()-interval '30 minutes') AS expired_claims
FROM public.buildpulse_agent_schedules;

SELECT count(*) AS live_queue_rows FROM pgmq.q_buildpulse_agent_jobs;
SELECT count(*) AS archived_queue_rows FROM pgmq.a_buildpulse_agent_jobs;

SELECT p.proname, p.prosecdef AS security_definer,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN (
 'buildpulse_claim_due_agent_schedules','buildpulse_enqueue_due_agent_jobs',
 'buildpulse_finish_agent_schedule','buildpulse_archive_agent_job','buildpulse_read_agent_jobs'
) ORDER BY p.proname;
ROLLBACK;
