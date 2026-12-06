-- REVIEW CANDIDATE ONLY. No bulk decisions or production application.
BEGIN;
CREATE INDEX bp_agent_pending_requested ON public.buildpulse_agent_approvals(requested_at,id) WHERE state='pending';
CREATE INDEX bp_agent_runs_unresolved ON public.buildpulse_agent_runs(agent_id,status) WHERE status IN ('running','awaiting_approval','approved');
CREATE FUNCTION public.bp_agent_review_snapshot(p_approval uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET timezone='UTC' AS $$
 SELECT jsonb_build_object('approval_id',p.id,'run_id',r.id,'action_key',p.action_key,'risk_level',p.risk_level,
 'approval_state',p.state,'requested_at',p.requested_at,'run_state',r.status,
 'agent_code',a.code,'agent_name',a.name,'agent_domain',a.domain,'summary',r.summary,'proposed_actions',r.proposed_actions)
 FROM public.buildpulse_agent_approvals p JOIN public.buildpulse_agent_runs r ON r.id=p.run_id
 JOIN public.buildpulse_agents a ON a.id=r.agent_id WHERE p.id=p_approval
$$;
CREATE FUNCTION public.bp_agent_review_revision(p_snapshot jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(p_snapshot::text,'UTF8')),'hex')
$$;
CREATE FUNCTION public.bp_agent_review_detail(p_approval uuid,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE snap jsonb;
BEGIN
 IF p_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.buildpulse_workforce_profiles p WHERE p.user_id=p_actor AND p.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.role_assignments r WHERE r.user_id=p_actor AND r.role IN ('founder','admin') AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 THEN RETURN jsonb_build_object('kind','forbidden'); END IF;
 snap:=public.bp_agent_review_snapshot(p_approval);
 IF snap IS NULL THEN RETURN jsonb_build_object('kind','not_found'); END IF;
 IF snap->>'approval_state'<>'pending' OR snap->>'run_state'<>'awaiting_approval' THEN RETURN jsonb_build_object('kind','not_reviewable'); END IF;
 RETURN jsonb_build_object('kind','reviewable','revision',public.bp_agent_review_revision(snap),'proposal',snap);
END $$;
CREATE FUNCTION public.bp_agent_decide(p_approval uuid,p_actor uuid,p_revision text,p_decision text,p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE snap jsonb; p public.buildpulse_agent_approvals%ROWTYPE; r public.buildpulse_agent_runs%ROWTYPE; aid uuid; next_state text; next_run text; decision_at timestamptz;
BEGIN
 IF p_actor IS NULL OR p_revision IS NULL OR p_revision !~ '^[a-f0-9]{64}$' OR p_decision IS NULL OR p_decision NOT IN ('approve','reject','expire')
 OR p_notes IS NULL OR length(trim(p_notes)) NOT BETWEEN 2 AND 2000 THEN RAISE EXCEPTION 'invalid_agent_decision'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_workforce_profiles f WHERE f.user_id=p_actor AND f.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.role_assignments v WHERE v.user_id=p_actor AND v.role IN ('founder','admin') AND v.revoked_at IS NULL AND (v.expires_at IS NULL OR v.expires_at>now()))
 THEN RETURN jsonb_build_object('kind','forbidden'); END IF;
 -- Consistent order: agent -> run -> approval. Match the admission lock.
 SELECT x.agent_id INTO aid FROM public.buildpulse_agent_runs x JOIN public.buildpulse_agent_approvals y ON y.run_id=x.id WHERE y.id=p_approval;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','not_found'); END IF;
 PERFORM id FROM public.buildpulse_agents WHERE id=aid FOR UPDATE;
 SELECT x.* INTO r FROM public.buildpulse_agent_runs x JOIN public.buildpulse_agent_approvals y ON y.run_id=x.id WHERE y.id=p_approval FOR UPDATE OF x;
 SELECT * INTO p FROM public.buildpulse_agent_approvals WHERE id=p_approval FOR UPDATE;
 IF NOT FOUND OR p.run_id IS DISTINCT FROM r.id OR r.agent_id IS DISTINCT FROM aid OR p.state<>'pending' OR r.status<>'awaiting_approval'
 THEN RETURN jsonb_build_object('kind','not_reviewable'); END IF;
 IF (SELECT count(*) FROM public.buildpulse_agent_approvals WHERE run_id=r.id)<>1 THEN RETURN jsonb_build_object('kind','multiple_decisions_require_reconciliation'); END IF;
 snap:=public.bp_agent_review_snapshot(p.id);
 IF public.bp_agent_review_revision(snap) IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('kind','revision_changed'); END IF;
 IF p_decision='expire' AND p.requested_at>=clock_timestamp()-interval '7 days' THEN RETURN jsonb_build_object('kind','not_expirable'); END IF;
 decision_at:=clock_timestamp();
 next_state:=CASE p_decision WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'expired' END;
 next_run:=CASE p_decision WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'cancelled' END;
 UPDATE public.buildpulse_agent_approvals SET state=next_state,decided_at=decision_at,decided_by=p_actor,notes=trim(p_notes) WHERE id=p.id AND state='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'approval_write_failed'; END IF;
 UPDATE public.buildpulse_agent_runs SET status=next_run,finished_at=CASE WHEN next_run='approved' THEN NULL ELSE decision_at END WHERE id=r.id AND status='awaiting_approval';
 IF NOT FOUND THEN RAISE EXCEPTION 'run_write_failed'; END IF;
 INSERT INTO public.buildpulse_workforce_audit_log(actor_user_id,action,resource_type,resource_id,metadata)
 VALUES(p_actor,'agent_'||next_state,'agent_run',r.id::text,jsonb_build_object('approval_id',p.id,'proposal_revision',p_revision,'risk_level',p.risk_level,'notes',trim(p_notes),'executed',false));
 RETURN jsonb_build_object('kind','decided','approvalId',p.id,'runId',r.id,'revision',p_revision,'state',next_state,'runState',next_run,'executed',false);
END $$;
REVOKE ALL ON FUNCTION public.bp_agent_review_snapshot(uuid),public.bp_agent_review_revision(jsonb),public.bp_agent_review_detail(uuid,uuid),public.bp_agent_decide(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_agent_review_snapshot(uuid),public.bp_agent_review_revision(jsonb),public.bp_agent_review_detail(uuid,uuid),public.bp_agent_decide(uuid,uuid,text,text,text) TO service_role;
COMMIT;
