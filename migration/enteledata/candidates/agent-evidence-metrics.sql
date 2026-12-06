-- REVIEW CANDIDATE: aggregate database evidence only; never merge or delete stories.
BEGIN;
CREATE FUNCTION public.bp_agent_duplicate_metrics()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 WITH grouped AS (
 SELECT content_hash,count(*) AS n FROM public.buildpulse_stories
 WHERE content_hash IS NOT NULL AND length(trim(content_hash))>0 GROUP BY content_hash
 )
 SELECT jsonb_build_object('hashed_story_rows',coalesce(sum(n),0),'duplicate_hash_groups',count(*) FILTER(WHERE n>1),
 'rows_in_duplicate_hash_groups',coalesce(sum(n) FILTER(WHERE n>1),0),'excess_rows_in_duplicate_hash_groups',coalesce(sum(n-1) FILTER(WHERE n>1),0)) FROM grouped
$$;
CREATE FUNCTION public.bp_agent_approval_metrics()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('observed_at',now(),
 'pending',(SELECT count(*) FROM public.buildpulse_agent_approvals WHERE state='pending'),
 'pending_over_7_days',(SELECT count(*) FROM public.buildpulse_agent_approvals WHERE state='pending' AND requested_at<now()-interval '7 days'),
 'approved_unexecuted',(SELECT count(*) FROM public.buildpulse_agent_runs WHERE status='approved'),
 'awaiting_approval',(SELECT count(*) FROM public.buildpulse_agent_runs WHERE status='awaiting_approval'),
 'pending_by_agent',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.pending DESC,x.code) FROM (
 SELECT a.code,a.domain,count(*) AS pending,count(*) FILTER(WHERE p.requested_at<now()-interval '7 days') AS older
 FROM public.buildpulse_agent_approvals p JOIN public.buildpulse_agent_runs r ON r.id=p.run_id
 JOIN public.buildpulse_agents a ON a.id=r.agent_id WHERE p.state='pending' GROUP BY a.code,a.domain
 ) x),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.bp_agent_duplicate_metrics(),public.bp_agent_approval_metrics() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_agent_duplicate_metrics(),public.bp_agent_approval_metrics() TO service_role;
COMMIT;
