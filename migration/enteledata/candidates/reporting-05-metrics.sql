-- Reporting queue read-only operator summary. No source text, credentials or lease tokens.
BEGIN;
CREATE FUNCTION public.bp_reporting_metrics()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object(
 'states',coalesce((SELECT jsonb_object_agg(state,n) FROM (SELECT state,count(*) n FROM public.buildpulse_reporting_jobs GROUP BY state) q),'{}'::jsonb),
 'due',(SELECT count(*) FROM public.buildpulse_reporting_jobs WHERE state IN ('queued','retry') AND available_at<=now()),
 'expired_leases',(SELECT count(*) FROM public.buildpulse_reporting_jobs WHERE state='running' AND lease_until<=now()),
 'oldest_due_at',(SELECT min(available_at) FROM public.buildpulse_reporting_jobs WHERE state IN ('queued','retry') AND available_at<=now()),
 'last_scan_at',(SELECT updated_at FROM public.buildpulse_reporting_scan WHERE singleton),
 'observed_at',now())
$$;
REVOKE ALL ON FUNCTION public.bp_reporting_metrics() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_reporting_metrics() TO service_role;
COMMIT;
