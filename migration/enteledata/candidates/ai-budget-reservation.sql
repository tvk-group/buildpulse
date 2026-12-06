-- CANDIDATE: qualify in isolated PostgreSQL/EnteleDATA before enabling.
-- All participating inference callers must use reservation mode; legacy/public chat
-- callers are not covered by this ledger. Unknown usage remains charged conservatively.
BEGIN;
CREATE TABLE public.buildpulse_ai_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task text NOT NULL REFERENCES public.buildpulse_ai_budgets(task),
 provider text NOT NULL CHECK(provider IN ('local','nvidia','openai')),
 budget_day date NOT NULL,
 reserved_tokens bigint NOT NULL CHECK(reserved_tokens BETWEEN 1 AND 1000000),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','settled')),
 charged_tokens bigint CHECK(charged_tokens IS NULL OR charged_tokens>=0),
 usage_event_id uuid UNIQUE REFERENCES public.buildpulse_ai_usage_events(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 settled_at timestamptz,
 CHECK((state='reserved' AND charged_tokens IS NULL AND usage_event_id IS NULL AND settled_at IS NULL)
 OR (state='settled' AND charged_tokens IS NOT NULL AND usage_event_id IS NOT NULL AND settled_at IS NOT NULL))
);
CREATE INDEX bp_ai_reservation_day_task ON public.buildpulse_ai_reservations(task,budget_day);
ALTER TABLE public.buildpulse_ai_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buildpulse_ai_reservations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.buildpulse_ai_reservations TO service_role;
CREATE FUNCTION public.bp_ai_reserve(p_task text,p_provider text,p_tokens bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE b public.buildpulse_ai_budgets%ROWTYPE; d date;
 n bigint; used numeric; unknown_usage bigint; rid uuid;
BEGIN
 IF p_provider IS NULL OR p_provider NOT IN ('local','nvidia','openai') OR p_tokens IS NULL OR p_tokens NOT BETWEEN 1 AND 1000000
 THEN RAISE EXCEPTION 'invalid_reservation'; END IF;
 -- Serialize all admissions and settlements for one task.
 SELECT * INTO b FROM public.buildpulse_ai_budgets WHERE task=p_task FOR UPDATE;
 IF NOT FOUND OR b.enabled IS NOT TRUE THEN RETURN jsonb_build_object('kind','denied','code','budget_disabled'); END IF;
 d:=(clock_timestamp() AT TIME ZONE 'UTC')::date;
 SELECT count(*),coalesce(sum(coalesce(charged_tokens,reserved_tokens)),0) INTO n,used
 FROM public.buildpulse_ai_reservations WHERE task=p_task AND budget_day=d;
 -- Include pre-cutover or otherwise unlinked usage recorded on this UTC day.
 SELECT n+count(*),used+coalesce(sum(greatest(coalesce(e.total_tokens,0),0)),0),
 count(*) FILTER(WHERE e.total_tokens IS NULL OR e.total_tokens<0)
 INTO n,used,unknown_usage
 FROM public.buildpulse_ai_usage_events e
 WHERE e.task=p_task AND e.created_at>=d::timestamp AT TIME ZONE 'UTC'
 AND e.created_at<(d+1)::timestamp AT TIME ZONE 'UTC'
 AND NOT EXISTS(SELECT 1 FROM public.buildpulse_ai_reservations r WHERE r.usage_event_id=e.id);
 IF b.daily_request_limit IS NOT NULL AND n>=b.daily_request_limit
 THEN RETURN jsonb_build_object('kind','denied','code','request_limit'); END IF;
 IF b.daily_token_limit IS NOT NULL AND (unknown_usage>0 OR used+p_tokens>b.daily_token_limit)
 THEN RETURN jsonb_build_object('kind','denied','code','token_limit_or_unknown_usage'); END IF;
 INSERT INTO public.buildpulse_ai_reservations(task,provider,budget_day,reserved_tokens)
 VALUES(p_task,p_provider,d,p_tokens) RETURNING id INTO rid;
 RETURN jsonb_build_object('kind','reserved','id',rid,'reserved_tokens',p_tokens,'budget_day',d);
END $$;
CREATE FUNCTION public.bp_ai_settle(p_id uuid,p_model text,p_status text,p_input bigint,p_output bigint,p_total bigint,p_duration integer,p_attempt integer,p_error text,p_prompt_key text,p_prompt_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE r public.buildpulse_ai_reservations%ROWTYPE; task_name text; eid uuid; charge bigint;
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('success','failure') OR p_model IS NULL OR length(p_model) NOT BETWEEN 1 AND 240
 OR p_duration IS NULL OR p_duration<0 OR p_attempt IS NULL OR p_attempt<1
 OR (p_input IS NOT NULL AND p_input<0) OR (p_output IS NOT NULL AND p_output<0) OR (p_total IS NOT NULL AND p_total<0)
 OR (p_total IS NOT NULL AND p_total<coalesce(p_input,0)+coalesce(p_output,0))
 THEN RAISE EXCEPTION 'invalid_usage_settlement'; END IF;
 SELECT task INTO task_name FROM public.buildpulse_ai_reservations WHERE id=p_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','not_found'); END IF;
 PERFORM task FROM public.buildpulse_ai_budgets WHERE task=task_name FOR UPDATE;
 SELECT * INTO r FROM public.buildpulse_ai_reservations WHERE id=p_id FOR UPDATE;
 IF r.state='settled' THEN RETURN jsonb_build_object('kind','already_settled','id',r.id,'usage_event_id',r.usage_event_id,'charged_tokens',r.charged_tokens); END IF;
 -- No automatic refund for ambiguous failures or process crashes.
 charge:=CASE WHEN p_status='success' AND p_total IS NOT NULL THEN p_total ELSE greatest(r.reserved_tokens,coalesce(p_total,0)) END;
 INSERT INTO public.buildpulse_ai_usage_events(task,provider,model,status,input_tokens,output_tokens,total_tokens,duration_ms,attempt,error_code,prompt_key,prompt_version)
 VALUES(r.task,r.provider,p_model,p_status,p_input,p_output,p_total,p_duration,p_attempt,left(p_error,240),p_prompt_key,p_prompt_version)
 RETURNING id INTO eid;
 UPDATE public.buildpulse_ai_reservations SET state='settled',charged_tokens=charge,usage_event_id=eid,settled_at=clock_timestamp() WHERE id=r.id;
 RETURN jsonb_build_object('kind','settled','id',r.id,'usage_event_id',eid,'charged_tokens',charge,'over_reservation',charge>r.reserved_tokens);
END $$;
REVOKE ALL ON FUNCTION public.bp_ai_reserve(text,text,bigint),public.bp_ai_settle(uuid,text,text,bigint,bigint,bigint,integer,integer,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_ai_reserve(text,text,bigint),public.bp_ai_settle(uuid,text,text,bigint,bigint,bigint,integer,integer,text,text,integer) TO service_role;
COMMIT;
