-- Isolated rehearsal only; requires schema and enqueue candidates.
BEGIN;
CREATE FUNCTION public.bp_full_translation_claim()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE j public.buildpulse_full_translation_jobs%ROWTYPE; snap jsonb; token uuid;
BEGIN
 -- Recover bounded exhausted leases, without deleting their history.
 WITH expired AS (
  SELECT id FROM public.buildpulse_full_translation_jobs
  WHERE state='running' AND lease_until<=now() AND attempts>=5
  ORDER BY lease_until,id FOR UPDATE SKIP LOCKED LIMIT 20
 )
 UPDATE public.buildpulse_full_translation_jobs q
 SET state='dead',lease_token=NULL,lease_until=NULL,last_error='lease_exhausted',updated_at=now()
 FROM expired e WHERE q.id=e.id;
 SELECT * INTO j FROM public.buildpulse_full_translation_jobs
 WHERE attempts<5 AND ((state IN ('queued','retry') AND available_at<=now()) OR (state='running' AND lease_until<=now()))
 ORDER BY CASE WHEN state='running' THEN lease_until ELSE available_at END,created_at,id
 FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','idle'); END IF;
 snap:=public.bp_full_translation_snapshot(j.story_id);
 IF snap IS NULL OR public.bp_full_translation_key(snap)<>j.snapshot_key THEN
  UPDATE public.buildpulse_full_translation_jobs SET state='superseded',lease_token=NULL,lease_until=NULL,last_error='source_changed',updated_at=now() WHERE id=j.id;
  RETURN jsonb_build_object('kind','superseded','job_id',j.id);
 END IF;
 token:=gen_random_uuid();
 UPDATE public.buildpulse_full_translation_jobs
 SET state='running',attempts=attempts+1,lease_token=token,lease_until=now()+interval '15 minutes',updated_at=now()
 WHERE id=j.id;
 RETURN jsonb_build_object('kind','claimed','job_id',j.id,'story_id',j.story_id,'article_id',j.article_id,'locale',j.locale,'lease_token',token,'attempt',j.attempts+1,'snapshot',snap);
END $$;
CREATE FUNCTION public.bp_full_translation_renew(p_job uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.buildpulse_full_translation_jobs
 SET lease_until=now()+interval '15 minutes',updated_at=now()
 WHERE id=p_job AND state='running' AND lease_token=p_token AND lease_until>now();
 RETURN FOUND;
END $$;
CREATE FUNCTION public.bp_full_translation_fail(p_job uuid,p_token uuid,p_code text,p_retry boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF p_code IS NULL OR p_code !~ '^[a-z][a-z0-9_]{0,79}$' THEN RAISE EXCEPTION 'invalid_error_code'; END IF;
 UPDATE public.buildpulse_full_translation_jobs SET
 state=CASE WHEN p_retry IS TRUE AND attempts<5 THEN 'retry' ELSE 'dead' END,
 available_at=now()+make_interval(secs=>least(3600,60*(2^attempts)::integer)),
 lease_token=NULL,lease_until=NULL,last_error=p_code,updated_at=now()
 WHERE id=p_job AND state='running' AND lease_token=p_token AND lease_until>now();
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.bp_full_translation_claim(),public.bp_full_translation_renew(uuid,uuid),public.bp_full_translation_fail(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_full_translation_claim(),public.bp_full_translation_renew(uuid,uuid),public.bp_full_translation_fail(uuid,uuid,text,boolean) TO service_role;
COMMIT;
