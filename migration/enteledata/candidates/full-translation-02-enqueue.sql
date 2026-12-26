-- Apply only after full-translation-01-schema.sql in an isolated rehearsal.
BEGIN;
CREATE FUNCTION public.bp_full_translation_snapshot(p_story uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET timezone='UTC' AS $$
 SELECT jsonb_build_object(
  'story',jsonb_build_object('id',s.id,'verification_state',s.verification_state,'publication_state',s.publication_state,'verified_at',s.verified_at,'verified_by',s.verified_by,'corrected_at',s.corrected_at,'canonical_source_url',s.canonical_source_url),
  'article',jsonb_build_object('id',a.id,'headline',a.headline,'dek',a.dek,'body_markdown',a.body_markdown,'key_facts',a.key_facts,'why_it_matters',a.why_it_matters,'context',a.context,'generation_state',a.generation_state,'published_at',a.published_at,'generated_by',a.generated_by,'evidence',a.evidence))
 FROM public.buildpulse_stories s
 JOIN public.buildpulse_story_articles a ON a.story_id=s.id
 WHERE s.id=p_story AND s.verification_state='verified' AND s.publication_state IN ('active','corrected')
   AND s.verified_at IS NOT NULL AND s.verified_by IS NOT NULL AND coalesce(s.canonical_source_url,'') LIKE 'https://%'
   AND a.generation_state='published' AND a.published_at<=now() AND length(trim(a.body_markdown))>0
   AND (s.publication_state<>'corrected' OR s.corrected_at IS NOT NULL)
   AND (s.corrected_at IS NULL OR (s.corrected_at<=a.published_at AND s.verified_at>=s.corrected_at))
$$;
CREATE FUNCTION public.bp_full_translation_key(p_snapshot jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(p_snapshot::text,'UTF8')),'hex')
$$;
CREATE FUNCTION public.bp_full_translation_enqueue(p_story uuid)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE snap jsonb; snapshot_hash text; n integer;
BEGIN
 snap:=public.bp_full_translation_snapshot(p_story);
 IF snap IS NULL THEN RETURN 0; END IF;
 snapshot_hash:=public.bp_full_translation_key(snap);
 INSERT INTO public.buildpulse_full_translation_jobs(story_id,article_id,snapshot_key,locale)
 SELECT p_story,(snap->'article'->>'id')::uuid,snapshot_hash,language_code
 FROM unnest(ARRAY['en','de','fr','tr','es','it','pt','ru','pl','nl','sv','no','fi','da','ro','hu','cs','el','bg','uk','zh','ja','ko','ar','hi']) AS l(language_code)
 ON CONFLICT(article_id,snapshot_key,locale) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
CREATE FUNCTION public.bp_full_translation_scan(p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE cursor_id uuid; r record; scanned integer:=0; added integer:=0;
BEGIN
 SELECT after_story_id INTO cursor_id FROM public.buildpulse_full_translation_scan WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'scan_state_unavailable'; END IF;
 FOR r IN SELECT a.story_id FROM public.buildpulse_story_articles a
  WHERE a.generation_state='published' AND a.published_at<=now()
    AND (cursor_id IS NULL OR a.story_id>cursor_id)
  ORDER BY a.story_id LIMIT greatest(1,least(coalesce(p_limit,20),50))
 LOOP
  added:=added+public.bp_full_translation_enqueue(r.story_id);
  cursor_id:=r.story_id; scanned:=scanned+1;
 END LOOP;
 IF scanned=0 THEN cursor_id:=NULL; END IF;
 UPDATE public.buildpulse_full_translation_scan SET after_story_id=cursor_id,updated_at=now() WHERE singleton;
 RETURN jsonb_build_object('scanned',scanned,'enqueued',added,'cycle_complete',scanned=0);
END $$;
REVOKE ALL ON FUNCTION public.bp_full_translation_snapshot(uuid),public.bp_full_translation_key(jsonb),public.bp_full_translation_enqueue(uuid),public.bp_full_translation_scan(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_full_translation_snapshot(uuid),public.bp_full_translation_key(jsonb),public.bp_full_translation_enqueue(uuid),public.bp_full_translation_scan(integer) TO service_role;
COMMIT;
