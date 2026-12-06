-- Candidate: bounded metadata-only approval inventory. Exact proposal content is fetched separately.
BEGIN;
CREATE FUNCTION public.bp_agent_review_list(p_actor uuid,p_code text DEFAULT NULL,p_after_at timestamptz DEFAULT NULL,p_after_id uuid DEFAULT NULL,p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET timezone='UTC' AS $$
DECLARE items jsonb;
BEGIN
 IF p_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.buildpulse_workforce_profiles p WHERE p.user_id=p_actor AND p.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.role_assignments r WHERE r.user_id=p_actor AND r.role IN ('founder','admin') AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 THEN RETURN jsonb_build_object('kind','forbidden'); END IF;
 IF (p_after_at IS NULL)<>(p_after_id IS NULL) OR (p_code IS NOT NULL AND p_code !~ '^[a-z0-9-]{1,100}$') THEN RAISE EXCEPTION 'invalid_review_cursor'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.requested_at,x.id),'[]'::jsonb) INTO items FROM (
 SELECT p.id,p.requested_at,p.risk_level,p.action_key,r.status AS run_state,a.code AS agent_code,a.name AS agent_name
 FROM public.buildpulse_agent_approvals p JOIN public.buildpulse_agent_runs r ON r.id=p.run_id
 JOIN public.buildpulse_agents a ON a.id=r.agent_id
 WHERE p.state='pending' AND (p_code IS NULL OR a.code=p_code)
 AND (p_after_at IS NULL OR (p.requested_at,p.id)>(p_after_at,p_after_id))
 ORDER BY p.requested_at,p.id LIMIT greatest(1,least(coalesce(p_limit,25),50))
 ) x;
 RETURN jsonb_build_object('kind','listed','items',items);
END $$;
REVOKE ALL ON FUNCTION public.bp_agent_review_list(uuid,text,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_agent_review_list(uuid,text,timestamptz,uuid,integer) TO service_role;
COMMIT;
