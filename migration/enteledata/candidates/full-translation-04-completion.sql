-- Isolated rehearsal only; requires candidates 01 through 03.
BEGIN;
CREATE FUNCTION public.bp_full_translation_complete(p_job uuid,p_token uuid,p_revision text,p_payload jsonb,p_auto_approved boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE j public.buildpulse_full_translation_jobs%ROWTYPE; snap jsonb; existing_job uuid; effective_auto boolean; legacy_decision text;
BEGIN
 SELECT * INTO j FROM public.buildpulse_full_translation_jobs
 WHERE id=p_job AND state='running' AND lease_token=p_token AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','lease_lost'); END IF;
 -- Keep the publication and correction rows stable during completion.
 PERFORM id FROM public.buildpulse_stories WHERE id=j.story_id FOR SHARE;
 PERFORM id FROM public.buildpulse_story_articles WHERE id=j.article_id AND story_id=j.story_id FOR SHARE;
 snap:=public.bp_full_translation_snapshot(j.story_id);
 IF snap IS NULL OR public.bp_full_translation_key(snap)<>j.snapshot_key THEN
  UPDATE public.buildpulse_full_translation_jobs SET state='superseded',lease_token=NULL,lease_until=NULL,last_error='source_changed',updated_at=now() WHERE id=j.id;
  RETURN jsonb_build_object('kind','superseded');
 END IF;
 IF p_revision IS NULL OR p_revision !~ '^[a-f0-9]{64}$'
  OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
  OR jsonb_typeof(p_payload->'title') IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_payload->'body_text') IS DISTINCT FROM 'string'
  OR length(trim(p_payload->>'title'))=0 OR length(trim(p_payload->>'body_text'))=0
  OR length(p_payload::text)>200000
  OR p_payload->'provenance'->>'article_id' IS DISTINCT FROM j.article_id::text
  OR jsonb_typeof(p_payload->'provenance'->'key_facts') IS DISTINCT FROM 'array'
  OR coalesce(jsonb_typeof(p_payload->'summary'),'missing') NOT IN ('string','null')
  OR coalesce(jsonb_typeof(p_payload->'provenance'->'why_it_matters'),'missing') NOT IN ('string','null')
  OR coalesce(jsonb_typeof(p_payload->'provenance'->'context'),'missing') NOT IN ('string','null')
  OR p_payload->'provenance'->>'article_revision' IS DISTINCT FROM p_revision
  OR p_payload->'provenance'->>'coverage' IS DISTINCT FROM 'full_article_v1'
 THEN RAISE EXCEPTION 'invalid_translation_payload'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'provenance'->'key_facts') f(value) WHERE jsonb_typeof(f.value)<>'string' OR length(trim(f.value#>>'{}'))=0) THEN RAISE EXCEPTION 'invalid_translation_facts'; END IF;
 IF p_auto_approved IS TRUE AND (
  p_payload->'provenance'->'automatic_review_passed' IS DISTINCT FROM 'true'::jsonb
  OR p_payload->'provenance'->>'release_mode' IS DISTINCT FROM 'automated_machine_translation'
 ) THEN RAISE EXCEPTION 'invalid_automatic_release_receipt'; END IF;
 -- A migration must not bypass a previous human decision on the same article revision.
 SELECT translation_state INTO legacy_decision FROM public.buildpulse_story_localizations
 WHERE story_id=j.story_id AND locale=j.locale AND provenance->>'article_revision'=p_revision
   AND translation_state IN ('approved','rejected') FOR SHARE;
 effective_auto:=p_auto_approved IS TRUE AND legacy_decision IS NULL;
 IF p_auto_approved IS TRUE AND NOT effective_auto THEN
  p_payload:=jsonb_set(p_payload,'{provenance,release_mode}','"human_review_required"'::jsonb);
  p_payload:=jsonb_set(p_payload,'{provenance,release_blocker}','"prior_legacy_editorial_decision"'::jsonb);
 END IF;
 INSERT INTO public.buildpulse_full_translation_versions(job_id,story_id,article_id,locale,article_revision,release_state,payload,release_mode,reviewed_at)
 VALUES(j.id,j.story_id,j.article_id,j.locale,p_revision,
 CASE WHEN effective_auto THEN 'approved' ELSE 'review' END,
 p_payload,CASE WHEN effective_auto THEN 'automated_machine_translation' ELSE 'human_review_required' END,
 CASE WHEN effective_auto THEN now() ELSE NULL END)
 ON CONFLICT(article_id,article_revision,locale) DO NOTHING;
 SELECT job_id INTO existing_job FROM public.buildpulse_full_translation_versions
 WHERE article_id=j.article_id AND article_revision=p_revision AND locale=j.locale;
 IF existing_job IS NULL THEN RAISE EXCEPTION 'translation_result_missing'; END IF;
 UPDATE public.buildpulse_full_translation_jobs SET state='completed',lease_token=NULL,lease_until=NULL,last_error=NULL,updated_at=now() WHERE id=j.id;
 RETURN jsonb_build_object('kind','completed','version_id',existing_job,'reused',existing_job<>j.id);
END $$;
REVOKE ALL ON FUNCTION public.bp_full_translation_complete(uuid,uuid,text,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_full_translation_complete(uuid,uuid,text,jsonb,boolean) TO service_role;
COMMIT;
