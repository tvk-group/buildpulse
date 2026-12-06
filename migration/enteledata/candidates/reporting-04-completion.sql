-- Requires reporting-01..03 and story-correction-history.sql.
-- Commits the article and the queue completion in one transaction.
BEGIN;
CREATE FUNCTION public.bp_reporting_complete(p_job uuid,p_token uuid,p_draft jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE j public.buildpulse_reporting_jobs%ROWTYPE; snap jsonb; prior jsonb; aid uuid; correction jsonb; s public.buildpulse_stories%ROWTYPE;
BEGIN
 SELECT * INTO j FROM public.buildpulse_reporting_jobs WHERE id=p_job AND state='running' AND lease_token=p_token AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','lease_lost'); END IF;
 SELECT * INTO s FROM public.buildpulse_stories WHERE id=j.story_id FOR UPDATE;
 PERFORM id FROM public.buildpulse_story_evidence WHERE story_id=j.story_id ORDER BY id FOR SHARE;
 PERFORM id FROM public.buildpulse_story_articles WHERE story_id=j.story_id FOR UPDATE;
 snap:=public.bp_reporting_snapshot(j.story_id,j.history_enabled);
 IF snap IS NULL OR public.bp_reporting_key(snap)<>j.snapshot_key THEN
  UPDATE public.buildpulse_reporting_jobs SET state='superseded',lease_token=NULL,lease_until=NULL,last_code='source_changed',updated_at=now() WHERE id=j.id;
  RETURN jsonb_build_object('kind','superseded');
 END IF;
 IF jsonb_typeof(p_draft) IS DISTINCT FROM 'object' OR length(p_draft::text)>200000
 OR jsonb_typeof(p_draft->'headline') IS DISTINCT FROM 'string' OR length(trim(p_draft->>'headline')) NOT BETWEEN 3 AND 240
 OR jsonb_typeof(p_draft->'dek') IS DISTINCT FROM 'string' OR length(trim(p_draft->>'dek')) NOT BETWEEN 20 AND 800
 OR jsonb_typeof(p_draft->'body_markdown') IS DISTINCT FROM 'string' OR length(trim(p_draft->>'body_markdown')) NOT BETWEEN 40 AND 35000
 OR jsonb_typeof(p_draft->'key_facts') IS DISTINCT FROM 'array' OR jsonb_typeof(p_draft->'evidence') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid_reporting_draft'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_draft->'evidence') e WHERE e->>'type'='report_generation_v2' AND e->>'source_revision' ~ '^[a-f0-9]{64}$' AND e->>'content_rights'='original_reporting_only')
 THEN RAISE EXCEPTION 'missing_reporting_provenance'; END IF;
 prior:=snap->'prior';
 IF prior IS NULL OR prior='null'::jsonb THEN
  INSERT INTO public.buildpulse_story_articles(story_id,slug,headline,dek,body_markdown,key_facts,why_it_matters,context,evidence,generation_state,generated_by,generated_at,updated_at)
  VALUES(j.story_id,'story-'||j.story_id::text,p_draft->>'headline',p_draft->>'dek',p_draft->>'body_markdown',p_draft->'key_facts',NULL,NULL,p_draft->'evidence','review','buildpulse-original-report-v2',now(),now())
  RETURNING id INTO aid;
 ELSIF prior->>'generation_state'='draft' THEN
  UPDATE public.buildpulse_story_articles SET headline=p_draft->>'headline',dek=p_draft->>'dek',body_markdown=p_draft->>'body_markdown',
  key_facts=p_draft->'key_facts',why_it_matters=NULL,context=NULL,evidence=p_draft->'evidence',generation_state='review',
  generated_by='buildpulse-original-report-v2',generated_at=now(),updated_at=now()
  WHERE id=(prior->>'id')::uuid AND story_id=j.story_id AND generation_state='draft'
  AND generated_by='buildpulse-story-enrichment-v1' AND reviewed_at IS NULL AND published_at IS NULL
  RETURNING id INTO aid;
 ELSE
  correction:=public.bp_stage_corrected_story_article(j.story_id,(prior->>'id')::uuid,(prior->>'updated_at')::timestamptz,snap->'story',p_draft);
  IF correction->>'kind'='staged' THEN aid:=(correction->>'article_id')::uuid; END IF;
 END IF;
 IF aid IS NULL THEN RAISE EXCEPTION 'reporting_article_not_confirmed'; END IF;
 UPDATE public.buildpulse_reporting_jobs SET state='completed',result_article_id=aid,lease_token=NULL,lease_until=NULL,last_code=NULL,updated_at=now() WHERE id=j.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'reporting_completion_not_confirmed'; END IF;
 RETURN jsonb_build_object('kind','completed','article_id',aid);
END $$;
REVOKE ALL ON FUNCTION public.bp_reporting_complete(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_reporting_complete(uuid,uuid,jsonb) TO service_role;
COMMIT;
