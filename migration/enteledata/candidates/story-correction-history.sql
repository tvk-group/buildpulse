-- REVIEW CANDIDATE: qualify on an isolated EnteleDATA/PostgreSQL restore.
-- The service can append prior article snapshots; it cannot edit or delete them.
BEGIN;
CREATE TABLE public.buildpulse_story_article_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 article_id uuid NOT NULL REFERENCES public.buildpulse_story_articles(id),
 story_id uuid NOT NULL REFERENCES public.buildpulse_stories(id),
 correction_at timestamptz NOT NULL,
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 archived_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(article_id,correction_at)
);
ALTER TABLE public.buildpulse_story_article_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buildpulse_story_article_history FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.buildpulse_story_article_history TO service_role;
CREATE FUNCTION public.bp_stage_corrected_story_article(
 p_story_id uuid,p_article_id uuid,p_expected_updated_at timestamptz,
 p_expected_story jsonb,p_draft jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.buildpulse_stories%ROWTYPE; a public.buildpulse_story_articles%ROWTYPE; archived uuid;
BEGIN
 IF jsonb_typeof(p_expected_story) IS DISTINCT FROM 'object' OR jsonb_typeof(p_draft) IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_draft->'headline') IS DISTINCT FROM 'string'
 OR length(trim(p_draft->>'headline')) NOT BETWEEN 3 AND 240
 OR jsonb_typeof(p_draft->'dek') IS DISTINCT FROM 'string'
 OR length(trim(p_draft->>'dek')) NOT BETWEEN 20 AND 800
 OR jsonb_typeof(p_draft->'body_markdown') IS DISTINCT FROM 'string'
 OR length(trim(p_draft->>'body_markdown')) NOT BETWEEN 40 AND 35000
 OR jsonb_typeof(p_draft->'key_facts') IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_draft->'evidence') IS DISTINCT FROM 'array'
 OR length(p_draft::text)>200000
 THEN RAISE EXCEPTION 'invalid_correction_draft'; END IF;
 SELECT * INTO s FROM public.buildpulse_stories WHERE id=p_story_id FOR UPDATE;
 IF NOT FOUND OR s.verification_state<>'verified' OR s.publication_state NOT IN ('active','corrected')
 OR s.corrected_at IS NULL OR s.verified_at IS NULL OR s.verified_at<s.corrected_at
 OR s.verified_by IS NULL OR coalesce(s.canonical_source_url,'') NOT LIKE 'https://%'
 OR s.verified_at IS DISTINCT FROM (p_expected_story->>'verified_at')::timestamptz
 OR s.corrected_at IS DISTINCT FROM (p_expected_story->>'corrected_at')::timestamptz
 OR s.verified_by IS DISTINCT FROM p_expected_story->>'verified_by'
 OR s.canonical_source_url IS DISTINCT FROM p_expected_story->>'canonical_source_url'
 OR s.title IS DISTINCT FROM p_expected_story->>'title'
 OR s.summary IS DISTINCT FROM p_expected_story->>'summary'
 THEN RETURN jsonb_build_object('kind','source_changed'); END IF;
 -- Lock all existing evidence rows before checking for contradictions.
 PERFORM id FROM public.buildpulse_story_evidence WHERE story_id=s.id ORDER BY id FOR SHARE;
 IF EXISTS(SELECT 1 FROM public.buildpulse_story_evidence WHERE story_id=s.id AND source_kind='contradicting')
 OR NOT EXISTS(SELECT 1 FROM public.buildpulse_story_evidence WHERE story_id=s.id AND source_kind='primary' AND source_url=s.canonical_source_url)
 THEN RETURN jsonb_build_object('kind','source_changed'); END IF;
 SELECT * INTO a FROM public.buildpulse_story_articles WHERE id=p_article_id AND story_id=s.id FOR UPDATE;
 IF NOT FOUND OR a.generation_state<>'published' OR a.published_at IS NULL
 OR a.published_at>=s.corrected_at OR a.updated_at IS DISTINCT FROM p_expected_updated_at
 THEN RETURN jsonb_build_object('kind','article_changed'); END IF;
 INSERT INTO public.buildpulse_story_article_history(article_id,story_id,correction_at,snapshot)
 VALUES(a.id,s.id,s.corrected_at,to_jsonb(a)) RETURNING id INTO archived;
 IF archived IS NULL THEN RAISE EXCEPTION 'article_archive_not_confirmed'; END IF;
 UPDATE public.buildpulse_story_articles SET
 headline=p_draft->>'headline',dek=p_draft->>'dek',body_markdown=p_draft->>'body_markdown',
 key_facts=p_draft->'key_facts',why_it_matters=NULL,context=NULL,evidence=p_draft->'evidence',
 hero_image_url=NULL,hero_image_source_url=NULL,hero_image_attribution=NULL,hero_image_rights_status='unknown',
 generation_state='review',generated_by='buildpulse-original-report-v2',generated_at=now(),reviewed_at=NULL,published_at=NULL,updated_at=now()
 WHERE id=a.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'corrected_draft_not_confirmed'; END IF;
 RETURN jsonb_build_object('kind','staged','article_id',a.id,'archive_id',archived);
END $$;
REVOKE ALL ON FUNCTION public.bp_stage_corrected_story_article(uuid,uuid,timestamptz,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_stage_corrected_story_article(uuid,uuid,timestamptz,jsonb,jsonb) TO service_role;
COMMIT;
