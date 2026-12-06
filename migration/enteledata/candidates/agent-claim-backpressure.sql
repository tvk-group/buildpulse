-- REVIEW CANDIDATE ONLY. Do not apply to production or include in automatic migrations.
-- Policy proposal: one unresolved proposal/run per draft agent, with low-risk jobs unaffected.
-- This preserves existing claim tokens and cadence behavior. Verify in isolated PostgreSQL
-- with the restored production schema, extension parity, grants, and concurrent workers first.
-- Existing approved-but-unexecuted and pending records must not be deleted to unblock an agent.
BEGIN;
CREATE OR REPLACE FUNCTION public.buildpulse_claim_due_agent_schedules(p_limit integer DEFAULT 30)
 RETURNS TABLE(schedule_id uuid, agent_code text, input_template text, claim_token uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO pg_catalog, public
AS $function$
BEGIN
 RETURN QUERY WITH due AS (
  SELECT s.id
  FROM public.buildpulse_agent_schedules s
  JOIN public.buildpulse_agents a ON a.id=s.agent_id
  WHERE a.enabled AND s.enabled AND s.cadence<>'manual'
    AND coalesce(s.next_run_at,now())<=now()
    AND (s.claimed_at IS NULL OR s.claimed_at<now()-interval '30 minutes')
    AND NOT EXISTS (
      SELECT 1 FROM public.buildpulse_agent_schedules other
      WHERE other.agent_id=s.agent_id AND other.id<>s.id
        AND other.claimed_at>=now()-interval '30 minutes'
    )
    AND s.id=(
      SELECT first_due.id FROM public.buildpulse_agent_schedules first_due
      WHERE first_due.agent_id=s.agent_id AND first_due.enabled
        AND first_due.cadence<>'manual'
        AND coalesce(first_due.next_run_at,now())<=now()
        AND (first_due.claimed_at IS NULL OR first_due.claimed_at<now()-interval '30 minutes')
      ORDER BY coalesce(first_due.next_run_at,now()), first_due.id
      LIMIT 1
    )
    AND (
      a.autonomy_level='execute_low_risk' OR (
        a.autonomy_level IN ('draft','approval_required')
        AND NOT EXISTS (
          SELECT 1 FROM public.buildpulse_agent_runs r
          WHERE r.agent_id=a.id AND r.status IN ('running','awaiting_approval','approved')
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.buildpulse_agent_runs r
          JOIN public.buildpulse_agent_approvals p ON p.run_id=r.id
          WHERE r.agent_id=a.id AND p.state='pending'
        )
      )
    )
  ORDER BY coalesce(s.next_run_at,now()),s.id
  FOR UPDATE OF s,a SKIP LOCKED
  LIMIT greatest(1,least(coalesce(p_limit,30),50))
 ), claimed AS (
  UPDATE public.buildpulse_agent_schedules s
  SET claim_token=gen_random_uuid(),claimed_at=now(),last_run_at=now(),last_run_status='running',
      next_run_at=CASE s.cadence
        WHEN 'quarter_hour' THEN now()+interval '15 minutes'
        WHEN 'hourly' THEN now()+interval '1 hour'
        WHEN 'daily' THEN now()+interval '1 day'
        WHEN 'weekly' THEN now()+interval '7 days'
        ELSE s.next_run_at END,
      updated_at=now()
  FROM due d WHERE s.id=d.id
  RETURNING s.id,s.agent_id,s.input_template,s.claim_token
 )
 SELECT c.id,a.code,c.input_template,c.claim_token
 FROM claimed c JOIN public.buildpulse_agents a ON a.id=c.agent_id
 WHERE a.enabled;
END
$function$;
-- Explicitly preserve the restricted service-only call surface.
REVOKE EXECUTE ON FUNCTION public.buildpulse_claim_due_agent_schedules(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buildpulse_claim_due_agent_schedules(integer) TO service_role;
COMMIT;
