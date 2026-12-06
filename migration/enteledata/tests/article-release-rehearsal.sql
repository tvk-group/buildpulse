\set ON_ERROR_STOP on
-- Fresh disposable database only. Fixture roles must exist.
DO $$
BEGIN
 IF current_database() !~ '^buildpulse_article_release_test_[a-z0-9_]+$' OR to_regclass('public.buildpulse_stories') IS NOT NULL THEN
  RAISE EXCEPTION 'Refusing to run outside a fresh disposable release fixture';
 END IF;
END $$;
CREATE TABLE public.buildpulse_stories(id uuid PRIMARY KEY,title text,summary text,verification_state text,publication_state text,verified_at timestamptz,verified_by text,canonical_source_url text,corrected_at timestamptz);
CREATE TABLE public.buildpulse_story_evidence(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),story_id uuid REFERENCES public.buildpulse_stories(id),source_url text,source_kind text);
CREATE TABLE public.buildpulse_story_articles(id uuid PRIMARY KEY,story_id uuid UNIQUE REFERENCES public.buildpulse_stories(id),headline text,dek text,body_markdown text,key_facts jsonb,why_it_matters text,context text,evidence jsonb,generation_state text,generated_by text,reviewed_at timestamptz,published_at timestamptz,updated_at timestamptz);
CREATE TABLE public.buildpulse_workforce_profiles(user_id uuid PRIMARY KEY,status text);
CREATE TABLE public.role_assignments(user_id uuid,role text,revoked_at timestamptz,expires_at timestamptz);
CREATE TABLE public.buildpulse_workforce_audit_log(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_user_id uuid,action text,resource_type text,resource_id text,metadata jsonb);
GRANT SELECT,UPDATE ON public.buildpulse_stories,public.buildpulse_story_evidence,public.buildpulse_story_articles TO service_role;
GRANT SELECT ON public.buildpulse_workforce_profiles,public.role_assignments TO service_role;
GRANT SELECT,INSERT ON public.buildpulse_workforce_audit_log TO service_role;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
\ir ../candidates/full-translation-01-schema.sql
\ir ../candidates/full-translation-02-enqueue.sql
\ir ../candidates/article-release-atomic.sql
BEGIN;
INSERT INTO public.buildpulse_stories VALUES('10000000-0000-4000-8000-000000000001','Fixture headline',repeat('Fixture source evidence. ',20),'verified','active',now()-interval '1 hour','fixture-editor','https://example.com/report',NULL);
INSERT INTO public.buildpulse_story_evidence(story_id,source_url,source_kind) SELECT id,canonical_source_url,'primary' FROM public.buildpulse_stories;
INSERT INTO public.buildpulse_story_articles VALUES('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Fixture original headline','Fixture original lead','A complete fictional test article used solely for qualification.','[]',NULL,NULL,jsonb_build_array(jsonb_build_object('type','report_generation_v2','source_revision',repeat('b',64),'content_rights','original_reporting_only')),'review','buildpulse-original-report-v2',NULL,NULL,now());
INSERT INTO public.buildpulse_workforce_profiles VALUES('10000000-0000-4000-8000-000000000003','active');
INSERT INTO public.role_assignments VALUES('10000000-0000-4000-8000-000000000003','editorial',NULL,NULL);
DO $$
BEGIN
 IF has_function_privilege('anon','public.bp_release_original_article(uuid,uuid,text,text,jsonb,jsonb,text,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.bp_release_original_article(uuid,uuid,text,text,jsonb,jsonb,text,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'public release privilege'; END IF;
END $$;
-- Deliberately deny the queue write to test rollback under the actual service role.
REVOKE INSERT ON public.buildpulse_full_translation_jobs FROM service_role;
SET LOCAL ROLE service_role;
DO $$
DECLARE s jsonb;a jsonb;r jsonb;
 aid constant uuid:='10000000-0000-4000-8000-000000000002'; actor constant uuid:='10000000-0000-4000-8000-000000000003';
BEGIN
 SELECT to_jsonb(x) INTO s FROM public.buildpulse_stories x;
 SELECT to_jsonb(x) INTO a FROM public.buildpulse_story_articles x;
 r:=public.bp_release_original_article(aid,'10000000-0000-4000-8000-000000000009',repeat('a',64),repeat('b',64),s,a,'Fixture review',true);
 IF r->>'kind'<>'forbidden' THEN RAISE EXCEPTION 'unauthorized release'; END IF;
 r:=public.bp_release_original_article(aid,actor,repeat('a',64),repeat('b',64),jsonb_set(s,'{title}','"changed"'::jsonb),a,'Fixture review',true);
 IF r->>'kind'<>'source_changed' THEN RAISE EXCEPTION 'stale source released'; END IF;
 r:=public.bp_release_original_article(aid,actor,repeat('a',64),repeat('b',64),s,jsonb_set(a,'{body_markdown}','"changed"'::jsonb),'Fixture review',true);
 IF r->>'kind'<>'article_changed' THEN RAISE EXCEPTION 'stale article released'; END IF;
 BEGIN
  PERFORM public.bp_release_original_article(aid,actor,repeat('a',64),repeat('b',64),s,a,'Fixture review',true);
  RAISE EXCEPTION 'expected queue permission failure';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF (SELECT generation_state FROM public.buildpulse_story_articles WHERE id=aid)<>'review' OR EXISTS(SELECT 1 FROM public.buildpulse_workforce_audit_log) THEN RAISE EXCEPTION 'partial publication survived rollback'; END IF;
END $$;
RESET ROLE;
GRANT INSERT ON public.buildpulse_full_translation_jobs TO service_role;
SET LOCAL ROLE service_role;
DO $$
DECLARE s jsonb;a jsonb;r jsonb;
 aid constant uuid:='10000000-0000-4000-8000-000000000002';actor constant uuid:='10000000-0000-4000-8000-000000000003';
BEGIN
 SELECT to_jsonb(x) INTO s FROM public.buildpulse_stories x;
 SELECT to_jsonb(x) INTO a FROM public.buildpulse_story_articles x;
 r:=public.bp_release_original_article(aid,actor,repeat('a',64),repeat('b',64),s,a,'Fixture review',true);
 IF r->>'kind'<>'published' OR (r->>'enqueued')::int<>25 THEN RAISE EXCEPTION 'atomic release or fanout failed'; END IF;
 IF (SELECT generation_state FROM public.buildpulse_story_articles WHERE id=aid)<>'published'
 OR (SELECT count(*) FROM public.buildpulse_workforce_audit_log)<>1
 OR (SELECT count(DISTINCT locale) FROM public.buildpulse_full_translation_jobs)<>25
 THEN RAISE EXCEPTION 'inconsistent release receipt'; END IF;
 r:=public.bp_release_original_article(aid,actor,repeat('a',64),repeat('b',64),s,a,'Duplicate fixture review',true);
 IF r->>'kind'='published' OR (SELECT count(*) FROM public.buildpulse_workforce_audit_log)<>1 THEN RAISE EXCEPTION 'duplicate release accepted'; END IF;
 RAISE NOTICE 'Atomic article publication fixture passed under service_role';
END $$;
RESET ROLE;
ROLLBACK;
