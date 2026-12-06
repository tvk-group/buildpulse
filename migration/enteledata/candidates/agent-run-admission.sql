-- REVIEW CANDIDATE ONLY. All new agent-run callers must use this admission RPC.
-- Existing scheduled Edge workers need coordinated retirement before activation.
BEGIN;
CREATE FUNCTION public.bp_agent_begin_run(p_code text,p_trigger text,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a public.buildpulse_agents%ROWTYPE; rid uuid;
BEGIN
 IF p_trigger IS NULL OR p_trigger NOT IN ('schedule','workforce','system') THEN RAISE EXCEPTION 'invalid_agent_trigger'; END IF;
 IF p_trigger='workforce' AND (p_actor IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.buildpulse_workforce_profiles f WHERE f.user_id=p_actor AND f.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.role_assignments v WHERE v.user_id=p_actor AND v.role IN ('founder','admin') AND v.revoked_at IS NULL AND (v.expires_at IS NULL OR v.expires_at>now())))
 THEN RETURN jsonb_build_object('kind','forbidden'); END IF;
 SELECT * INTO a FROM public.buildpulse_agents WHERE code=p_code AND enabled FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','unavailable'); END IF;
 IF a.autonomy_level NOT IN ('draft','approval_required','execute_low_risk') THEN RETURN jsonb_build_object('kind','unavailable'); END IF;
 IF EXISTS(SELECT 1 FROM public.buildpulse_agent_runs r WHERE r.agent_id=a.id AND r.status IN ('running','awaiting_approval','approved'))
 OR EXISTS(SELECT 1 FROM public.buildpulse_agent_runs r JOIN public.buildpulse_agent_approvals p ON p.run_id=r.id WHERE r.agent_id=a.id AND p.state='pending')
 THEN RETURN jsonb_build_object('kind','blocked','reason','unresolved_work'); END IF;
 INSERT INTO public.buildpulse_agent_runs(agent_id,trigger_type,triggered_by,status,started_at)
 VALUES(a.id,p_trigger,p_actor,'running',now()) RETURNING id INTO rid;
 RETURN jsonb_build_object('kind','started','runId',rid,'agentId',a.id);
END $$;
CREATE FUNCTION public.bp_agent_save_proposal(p_run uuid,p_summary text,p_provider text,p_model text,p_risk text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE r public.buildpulse_agent_runs%ROWTYPE; aid uuid; approval uuid;
BEGIN
 IF p_summary IS NULL OR length(trim(p_summary)) NOT BETWEEN 1 AND 20000
 OR p_provider IS NULL OR length(p_provider) NOT BETWEEN 1 AND 120
 OR p_model IS NULL OR length(p_model) NOT BETWEEN 1 AND 240
 OR p_risk IS NULL OR p_risk NOT IN ('medium','high') THEN RAISE EXCEPTION 'invalid_agent_proposal'; END IF;
 SELECT agent_id INTO aid FROM public.buildpulse_agent_runs WHERE id=p_run;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','not_found'); END IF;
 PERFORM id FROM public.buildpulse_agents WHERE id=aid FOR UPDATE;
 SELECT * INTO r FROM public.buildpulse_agent_runs WHERE id=p_run FOR UPDATE;
 IF NOT FOUND OR r.agent_id IS DISTINCT FROM aid OR r.status<>'running' THEN RETURN jsonb_build_object('kind','not_running'); END IF;
 IF EXISTS(SELECT 1 FROM public.buildpulse_agent_approvals WHERE run_id=r.id) THEN RETURN jsonb_build_object('kind','already_has_approval'); END IF;
 UPDATE public.buildpulse_agent_runs SET status='awaiting_approval',summary=p_summary,
 proposed_actions=jsonb_build_array(jsonb_build_object('provider',p_provider,'model',p_model,'output',p_summary,'executionMode','proposal_requires_review')),
 finished_at=NULL WHERE id=r.id AND status='running';
 IF NOT FOUND THEN RAISE EXCEPTION 'proposal_write_failed'; END IF;
 INSERT INTO public.buildpulse_agent_approvals(run_id,action_key,risk_level)
 VALUES(r.id,CASE WHEN p_risk='high' THEN 'review_high_risk_output' ELSE 'apply_output' END,p_risk) RETURNING id INTO approval;
 IF approval IS NULL THEN RAISE EXCEPTION 'approval_write_failed'; END IF;
 RETURN jsonb_build_object('kind','proposal_saved','runId',r.id,'approvalId',approval,'status','awaiting_approval','executed',false);
END $$;
REVOKE ALL ON FUNCTION public.bp_agent_begin_run(text,text,uuid),public.bp_agent_save_proposal(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_agent_begin_run(text,text,uuid),public.bp_agent_save_proposal(uuid,text,text,text,text) TO service_role;
COMMIT;
