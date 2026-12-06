-- Isolated rehearsal only. Atomic editorial review of one immutable version.
BEGIN;
CREATE FUNCTION public.bp_full_translation_review(p_version uuid,p_actor uuid,p_decision text,p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE v public.buildpulse_full_translation_versions%ROWTYPE; j public.buildpulse_full_translation_jobs%ROWTYPE; snap jsonb;
BEGIN
 IF p_actor IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approve','reject')
    OR p_notes IS NULL OR length(trim(p_notes)) NOT BETWEEN 2 AND 2000
 THEN RAISE EXCEPTION 'invalid_review'; END IF;
 -- Recheck the active role at the database boundary. API also checks session/MFA.
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_workforce_profiles p WHERE p.user_id=p_actor AND p.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.role_assignments r WHERE r.user_id=p_actor AND r.role IN ('founder','admin','editorial') AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 THEN RETURN jsonb_build_object('kind','forbidden'); END IF;
 SELECT * INTO v FROM public.buildpulse_full_translation_versions WHERE job_id=p_version FOR UPDATE;
 IF NOT FOUND OR v.release_state<>'review' THEN RETURN jsonb_build_object('kind','not_reviewable'); END IF;
 SELECT * INTO j FROM public.buildpulse_full_translation_jobs WHERE id=v.job_id AND state='completed';
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','not_reviewable'); END IF;
 PERFORM id FROM public.buildpulse_stories WHERE id=v.story_id FOR SHARE;
 PERFORM id FROM public.buildpulse_story_articles WHERE id=v.article_id AND story_id=v.story_id FOR SHARE;
 snap:=public.bp_full_translation_snapshot(v.story_id);
 IF p_decision='approve' AND (snap IS NULL OR public.bp_full_translation_key(snap)<>j.snapshot_key)
 THEN RETURN jsonb_build_object('kind','superseded'); END IF;
 UPDATE public.buildpulse_full_translation_versions SET
  release_state=CASE WHEN p_decision='approve' THEN 'approved' ELSE 'rejected' END,
  release_mode='human_reviewed',reviewed_at=now(),reviewed_by=p_actor
 WHERE job_id=p_version AND release_state='review';
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','not_reviewable'); END IF;
 INSERT INTO public.buildpulse_workforce_audit_log(actor_user_id,action,resource_type,resource_id,metadata)
 VALUES(p_actor,'full_translation_'||p_decision,'story_translation_version',p_version::text,jsonb_build_object('story_id',v.story_id,'locale',v.locale,'article_revision',v.article_revision,'notes',trim(p_notes)));
 RETURN jsonb_build_object('kind','reviewed','state',CASE WHEN p_decision='approve' THEN 'approved' ELSE 'rejected' END);
END $$;
REVOKE ALL ON FUNCTION public.bp_full_translation_review(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_full_translation_review(uuid,uuid,text,text) TO service_role;
COMMIT;
