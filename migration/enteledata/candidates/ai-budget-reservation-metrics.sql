-- Isolated qualification candidate, applied after ai-budget-reservation.sql.
-- Read-only aggregate ledger visibility; no prompts, secrets or per-user content.
BEGIN;
CREATE FUNCTION public.bp_ai_reservation_metrics()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('observed_at',now(),'budget_day',(now() AT TIME ZONE 'UTC')::date,
 'tasks',coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.task),'[]'::jsonb))
 FROM (
 SELECT b.task,b.enabled,b.daily_request_limit,b.daily_token_limit,
 count(r.id) AS reservation_count,
 count(r.id) FILTER(WHERE r.state='reserved') AS outstanding,
 count(r.id) FILTER(WHERE r.state='reserved' AND r.created_at<now()-interval '15 minutes') AS outstanding_over_15m,
 coalesce(sum(coalesce(r.charged_tokens,r.reserved_tokens)),0) AS reserved_or_charged_tokens,
 count(r.id) FILTER(WHERE r.charged_tokens>r.reserved_tokens) AS over_reservation_count
 FROM public.buildpulse_ai_budgets b
 LEFT JOIN public.buildpulse_ai_reservations r ON r.task=b.task AND r.budget_day=(now() AT TIME ZONE 'UTC')::date
 GROUP BY b.task,b.enabled,b.daily_request_limit,b.daily_token_limit
 ) q
$$;
REVOKE ALL ON FUNCTION public.bp_ai_reservation_metrics() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_ai_reservation_metrics() TO service_role;
COMMIT;
