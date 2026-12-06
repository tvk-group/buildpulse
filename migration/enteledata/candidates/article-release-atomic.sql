-- Candidate only: requires qualified full-translation queue if p_enqueue is true.
-- The API computes article_revision from the exact displayed text; SQL compares the
-- supplied source/article snapshot under locks and records the authorization atomically.
BEGIN;
CREATE FUNCTION public.bp_release_original_article(
 p_article uuid,p_actor uuid,p_revision text,p_source_revision text,
 p_expected_story jsonb,p_expected_article jsonb,p_notes text,p_enqueue boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.buildpulse_stories%ROWTYPE;a public.buildpulse_story_articles%ROWTYPE;
        aid bigint; released timestamptz:=now(); receipt jsonb; n integer:=0; sid uuid;
BEGIN
 IF p_actor IS NULL OR p_revision IS NULL OR p_revision !~ '^[a-f0-9]{64}$'
 OR p_source_revision IS NULL OR p_source_revision !~ '^[a-f0-9]{64}$'
 OR jsonb_typeof(p_expected_story) IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_expected_article) IS DISTINCT FROM 'object'
 OR p_notes IS NULL OR length(trim(p_notes)) NOT BETWEEN 2 AND 2000
 THEN RAISE EXCEPTION 'invalid_article_release'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_workforce_profiles p WHERE p.user_id=p_actor AND p.status='active')
 OR NOT EXISTS(SELECT 1 FROM public.role_assignments r WHERE r.user_id=p_actor AND r.role IN ('founder','admin','editorial') AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 THEN RETURN jsonb_build_object('kind','forbidden'); END IF;
 SELECT story_id INTO sid FROM public.buildpulse_story_articles WHERE id=p_article;
 IF NOT FOUND THEN RETURN jsonb_build_object('kind','not_reviewable'); END IF;
 SELECT * INTO s FROM public.buildpulse_stories WHERE id=sid FOR UPDATE;
 IF NOT FOUND OR s.verification_state<>'verified' OR s.publication_state NOT IN ('active','corrected')
 OR s.verified_at IS NULL OR length(trim(coalesce(s.verified_by,'')))=0
 OR coalesce(s.canonical_source_url,'') NOT LIKE 'https://%'
 OR (s.publication_state='corrected' AND s.corrected_at IS NULL)
 OR (s.corrected_at IS NOT NULL AND s.verified_at<s.corrected_at)
 OR s.id::text IS DISTINCT FROM p_expected_story->>'id'
 OR s.title IS DISTINCT FROM p_expected_story->>'title'
 OR s.summary IS DISTINCT FROM p_expected_story->>'summary'
 OR s.verification_state IS DISTINCT FROM p_expected_story->>'verification_state'
 OR s.publication_state IS DISTINCT FROM p_expected_story->>'publication_state'
 OR s.verified_by IS DISTINCT FROM p_expected_story->>'verified_by'
 OR s.canonical_source_url IS DISTINCT FROM p_expected_story->>'canonical_source_url'
 OR s.verified_at IS DISTINCT FROM (p_expected_story->>'verified_at')::timestamptz
 OR s.corrected_at IS DISTINCT FROM (p_expected_story->>'corrected_at')::timestamptz
 THEN RETURN jsonb_build_object('kind','source_changed'); END IF;
 PERFORM id FROM public.buildpulse_story_evidence WHERE story_id=s.id ORDER BY id FOR SHARE;
 IF EXISTS(SELECT 1 FROM public.buildpulse_story_evidence WHERE story_id=s.id AND source_kind='contradicting')
 OR NOT EXISTS(SELECT 1 FROM public.buildpulse_story_evidence WHERE story_id=s.id AND source_kind='primary' AND source_url=s.canonical_source_url)
 THEN RETURN jsonb_build_object('kind','source_changed'); END IF;
 SELECT * INTO a FROM public.buildpulse_story_articles WHERE id=p_article AND story_id=s.id FOR UPDATE;
 IF NOT FOUND OR a.generation_state<>'review' OR a.generated_by<>'buildpulse-original-report-v2' OR a.published_at IS NOT NULL
 OR a.updated_at IS DISTINCT FROM (p_expected_article->>'updated_at')::timestamptz
 OR a.headline IS DISTINCT FROM p_expected_article->>'headline'
 OR a.dek IS DISTINCT FROM p_expected_article->>'dek'
 OR a.body_markdown IS DISTINCT FROM p_expected_article->>'body_markdown'
 OR a.key_facts IS DISTINCT FROM p_expected_article->'key_facts'
 OR a.why_it_matters IS DISTINCT FROM p_expected_article->>'why_it_matters'
 OR a.context IS DISTINCT FROM p_expected_article->>'context'
 OR a.evidence IS DISTINCT FROM p_expected_article->'evidence'
 OR length(trim(coalesce(a.body_markdown,'')))=0
 THEN RETURN jsonb_build_object('kind','article_changed'); END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a.evidence) e WHERE e->>'type'='report_generation_v2' AND e->>'source_revision'=p_source_revision AND e->>'content_rights'='original_reporting_only')
 THEN RETURN jsonb_build_object('kind','source_changed'); END IF;
 INSERT INTO public.buildpulse_workforce_audit_log(actor_user_id,action,resource_type,resource_id,metadata)
 VALUES(p_actor,'story_article_release_authorized','story_article',a.id::text,jsonb_build_object('article_revision',p_revision,'source_revision',p_source_revision,'notes',trim(p_notes))) RETURNING id INTO aid;
 IF aid IS NULL THEN RAISE EXCEPTION 'article_release_audit_failed'; END IF;
 receipt:=jsonb_build_object('type','editorial_release_v1','article_revision',p_revision,'source_revision',p_source_revision,'verified_at',p_expected_story->>'verified_at','corrected_at',p_expected_story->>'corrected_at','canonical_source_url',s.canonical_source_url,'authorized_audit_id',aid::text,'released_at',released);
 UPDATE public.buildpulse_story_articles SET generation_state='published',reviewed_at=released,published_at=released,updated_at=released,evidence=evidence||jsonb_build_array(receipt) WHERE id=a.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'article_release_not_confirmed'; END IF;
 IF p_enqueue IS TRUE THEN n:=public.bp_full_translation_enqueue(s.id);IF n IS NULL OR n<0 THEN RAISE EXCEPTION 'translation_enqueue_not_confirmed'; END IF;END IF;
 RETURN jsonb_build_object('kind','published','id',a.id,'storyId',s.id,'publishedAt',released,'revision',p_revision,'enqueued',n);
END $$;
REVOKE ALL ON FUNCTION public.bp_release_original_article(uuid,uuid,text,text,jsonb,jsonb,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_release_original_article(uuid,uuid,text,text,jsonb,jsonb,text,boolean) TO service_role;
COMMIT;
