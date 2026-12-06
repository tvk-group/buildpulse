-- Requires reporting-01-schema.sql. Isolated migration rehearsal only.
BEGIN;
CREATE FUNCTION public.bp_reporting_snapshot(p_story uuid,p_history boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET timezone='UTC' AS $$
 SELECT jsonb_build_object('story',jsonb_build_object('id',s.id,'title',s.title,'summary',s.summary,
 'verification_state',s.verification_state,'publication_state',s.publication_state,
 'verified_at',s.verified_at,'verified_by',s.verified_by,'canonical_source_url',s.canonical_source_url,'corrected_at',s.corrected_at),
 'prior',CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object('id',a.id,'generation_state',a.generation_state,
 'generated_by',a.generated_by,'published_at',a.published_at,'reviewed_at',a.reviewed_at,'updated_at',a.updated_at) END,
 'history_enabled',coalesce(p_history AND a.generation_state='published',false))
 FROM public.buildpulse_stories s
 LEFT JOIN public.buildpulse_story_articles a ON a.story_id=s.id
 WHERE s.id=p_story AND s.verification_state='verified' AND s.publication_state IN ('active','corrected')
 AND s.verified_at IS NOT NULL AND length(trim(coalesce(s.verified_by,'')))>0
 AND s.canonical_source_url LIKE 'https://%' AND length(trim(coalesce(s.title,'')))>0
 AND length(trim(coalesce(s.summary,''))) BETWEEN 300 AND 8000
 AND (s.publication_state<>'corrected' OR s.corrected_at IS NOT NULL)
 AND (s.corrected_at IS NULL OR s.verified_at>=s.corrected_at)
 AND EXISTS(SELECT 1 FROM public.buildpulse_story_evidence e WHERE e.story_id=s.id AND e.source_kind='primary' AND e.source_url=s.canonical_source_url)
 AND NOT EXISTS(SELECT 1 FROM public.buildpulse_story_evidence e WHERE e.story_id=s.id AND e.source_kind='contradicting')
 AND (a.id IS NULL OR (a.generation_state='draft' AND a.generated_by='buildpulse-story-enrichment-v1' AND a.reviewed_at IS NULL AND a.published_at IS NULL)
 OR (p_history IS TRUE AND a.generation_state='published' AND a.published_at<s.corrected_at AND a.updated_at IS NOT NULL))
$$;
CREATE FUNCTION public.bp_reporting_key(p_snapshot jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(p_snapshot::text,'UTF8')),'hex')
$$;
CREATE FUNCTION public.bp_reporting_scan(p_limit integer DEFAULT 30,p_history boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE cursor_id uuid; r record; snap jsonb; scanned integer:=0; added integer:=0; n integer;
BEGIN
 SELECT after_story_id INTO cursor_id FROM public.buildpulse_reporting_scan WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'report_scan_unavailable'; END IF;
 FOR r IN SELECT s.id FROM public.buildpulse_stories s WHERE s.verification_state='verified'
 AND (cursor_id IS NULL OR s.id>cursor_id) ORDER BY s.id LIMIT greatest(1,least(coalesce(p_limit,30),100))
 LOOP
  cursor_id:=r.id; scanned:=scanned+1;
  snap:=public.bp_reporting_snapshot(r.id,coalesce(p_history,false));
  IF snap IS NOT NULL THEN
   INSERT INTO public.buildpulse_reporting_jobs(story_id,snapshot_key,history_enabled)
   VALUES(r.id,public.bp_reporting_key(snap),(snap->>'history_enabled')::boolean) ON CONFLICT(story_id,snapshot_key) DO NOTHING;
   GET DIAGNOSTICS n=ROW_COUNT;added:=added+n;
  END IF;
 END LOOP;
 IF scanned=0 THEN cursor_id:=NULL; END IF;
 UPDATE public.buildpulse_reporting_scan SET after_story_id=cursor_id,updated_at=now() WHERE singleton;
 RETURN jsonb_build_object('scanned',scanned,'enqueued',added,'cycle_complete',scanned=0);
END $$;
REVOKE ALL ON FUNCTION public.bp_reporting_snapshot(uuid,boolean),public.bp_reporting_key(jsonb),public.bp_reporting_scan(integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_reporting_snapshot(uuid,boolean),public.bp_reporting_key(jsonb),public.bp_reporting_scan(integer,boolean) TO service_role;
COMMIT;
