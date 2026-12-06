\set ON_ERROR_STOP on
-- Run only on a fresh, disposable PostgreSQL 14+ database in an isolated cluster.
-- The required anon/authenticated/service_role fixture roles must already exist.
DO $$
BEGIN
 IF current_database() !~ '^buildpulse_translation_test_[a-z0-9_]+$' THEN
  RAISE EXCEPTION 'Refusing to run outside an explicitly named disposable translation test database';
 END IF;
 IF to_regclass('public.buildpulse_stories') IS NOT NULL THEN
  RAISE EXCEPTION 'Refusing to run on a database with existing BuildPulse tables';
 END IF;
END $$;
CREATE TABLE public.buildpulse_stories(id uuid PRIMARY KEY, verification_state text, publication_state text, verified_at timestamptz, verified_by text, corrected_at timestamptz, canonical_source_url text);
CREATE TABLE public.buildpulse_story_articles(id uuid PRIMARY KEY, story_id uuid UNIQUE REFERENCES public.buildpulse_stories(id), headline text, dek text, body_markdown text, key_facts jsonb, why_it_matters text, context text, generation_state text, published_at timestamptz, generated_by text, evidence jsonb);
CREATE TABLE public.buildpulse_story_localizations(story_id uuid,locale text,translation_state text,provenance jsonb,PRIMARY KEY(story_id,locale));
CREATE TABLE public.buildpulse_workforce_profiles(user_id uuid PRIMARY KEY,status text);
CREATE TABLE public.role_assignments(user_id uuid,role text,revoked_at timestamptz,expires_at timestamptz);
CREATE TABLE public.buildpulse_workforce_audit_log(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_user_id uuid,action text,resource_type text,resource_id text,metadata jsonb);
\ir ../candidates/full-translation-01-schema.sql
\ir ../candidates/full-translation-02-enqueue.sql
\ir ../candidates/full-translation-03-leases.sql
\ir ../candidates/full-translation-04-completion.sql
\ir ../candidates/full-translation-05-review.sql
BEGIN;
INSERT INTO public.buildpulse_stories VALUES('10000000-0000-4000-8000-000000000001','verified','active',now()-interval '2 hours','fixture-editor',NULL,'https://example.com/report');
INSERT INTO public.buildpulse_story_articles VALUES('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Fixture headline','Fixture dek','Fixture full body','[]',NULL,NULL,'published',now()-interval '1 hour','fixture','[]');
INSERT INTO public.buildpulse_workforce_profiles VALUES('10000000-0000-4000-8000-000000000003','active');
INSERT INTO public.role_assignments VALUES('10000000-0000-4000-8000-000000000003','editorial',NULL,NULL);
DO $$
DECLARE j jsonb; answer jsonb; p jsonb; jid uuid; token uuid; story constant uuid:='10000000-0000-4000-8000-000000000001'; article constant uuid:='10000000-0000-4000-8000-000000000002'; actor constant uuid:='10000000-0000-4000-8000-000000000003'; rev constant text:=repeat('a',64); wrong constant uuid:='10000000-0000-4000-8000-000000000009';
BEGIN
 IF public.bp_full_translation_enqueue(story)<>25 THEN RAISE EXCEPTION 'fanout failed'; END IF;
 IF public.bp_full_translation_enqueue(story)<>0 THEN RAISE EXCEPTION 'idempotency failed'; END IF;
 IF (SELECT count(DISTINCT locale) FROM public.buildpulse_full_translation_jobs)<>25 THEN RAISE EXCEPTION 'locale coverage failed'; END IF;
 IF has_function_privilege('anon','public.bp_full_translation_claim()','EXECUTE') OR has_function_privilege('authenticated','public.bp_full_translation_complete(uuid,uuid,text,jsonb,boolean)','EXECUTE') THEN RAISE EXCEPTION 'public RPC privilege leak'; END IF;
 IF NOT has_function_privilege('service_role','public.bp_full_translation_claim()','EXECUTE') THEN RAISE EXCEPTION 'service RPC grant absent'; END IF;
 IF has_table_privilege('anon','public.buildpulse_full_translation_versions','SELECT') THEN RAISE EXCEPTION 'public table grant leak'; END IF;
 j:=public.bp_full_translation_claim(); jid:=(j->>'job_id')::uuid; token:=(j->>'lease_token')::uuid;
 IF j->>'kind'<>'claimed' OR (j->>'attempt')::int<>1 THEN RAISE EXCEPTION 'claim failed'; END IF;
 IF public.bp_full_translation_renew(jid,wrong) THEN RAISE EXCEPTION 'wrong token renewed'; END IF;
 IF NOT public.bp_full_translation_renew(jid,token) THEN RAISE EXCEPTION 'valid token not renewed'; END IF;
 p:=jsonb_build_object('title','Translated headline','summary','Translated dek','body_text','Translated body','provenance',jsonb_build_object('article_id',article,'article_revision',rev,'coverage','full_article_v1','key_facts','[]'::jsonb,'why_it_matters',NULL,'context',NULL,'release_mode','automated_machine_translation','automatic_review_passed',true));
 answer:=public.bp_full_translation_complete(jid,wrong,rev,p,true);
 IF answer->>'kind'<>'lease_lost' THEN RAISE EXCEPTION 'invalid lease completed'; END IF;
 INSERT INTO public.buildpulse_story_localizations VALUES(story,j->>'locale','rejected',jsonb_build_object('article_revision',rev));
 answer:=public.bp_full_translation_complete(jid,token,rev,p,true);
 IF answer->>'kind'<>'completed' THEN RAISE EXCEPTION 'valid completion failed'; END IF;
 IF (SELECT release_state FROM public.buildpulse_full_translation_versions WHERE job_id=jid)<>'review' THEN RAISE EXCEPTION 'legacy decision bypassed'; END IF;
 answer:=public.bp_full_translation_review(jid,wrong,'approve','Unauthorised fixture');
 IF answer->>'kind'<>'forbidden' THEN RAISE EXCEPTION 'unauthorized review'; END IF;
 answer:=public.bp_full_translation_review(jid,actor,'approve','Fixture editorial review');
 IF answer->>'state'<>'approved' THEN RAISE EXCEPTION 'review failed'; END IF;
 IF (SELECT count(*) FROM public.buildpulse_workforce_audit_log WHERE resource_id=jid::text)<>1 THEN RAISE EXCEPTION 'review audit missing'; END IF;
 IF public.bp_full_translation_review(jid,actor,'reject','Second decision')->>'kind'<>'not_reviewable' THEN RAISE EXCEPTION 'final decision overwritten'; END IF;
 j:=public.bp_full_translation_claim(); jid:=(j->>'job_id')::uuid; token:=(j->>'lease_token')::uuid;
 IF NOT public.bp_full_translation_fail(jid,token,'provider_timeout',true) THEN RAISE EXCEPTION 'retry failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_full_translation_jobs WHERE id=jid AND state='retry' AND available_at>now() AND lease_token IS NULL) THEN RAISE EXCEPTION 'retry state incorrect'; END IF;
 UPDATE public.buildpulse_full_translation_jobs SET available_at=now()-interval '1 day',attempts=4 WHERE id=jid;
 j:=public.bp_full_translation_claim(); token:=(j->>'lease_token')::uuid;
 IF (j->>'job_id')::uuid<>jid OR (j->>'attempt')::int<>5 THEN RAISE EXCEPTION 'retry claim failed'; END IF;
 IF NOT public.bp_full_translation_fail(jid,token,'provider_timeout',true) OR NOT EXISTS(SELECT 1 FROM public.buildpulse_full_translation_jobs WHERE id=jid AND state='dead') THEN RAISE EXCEPTION 'retry cap failed'; END IF;
 j:=public.bp_full_translation_claim(); jid:=(j->>'job_id')::uuid; token:=(j->>'lease_token')::uuid;
 UPDATE public.buildpulse_stories SET publication_state='corrected',corrected_at=now() WHERE id=story;
 answer:=public.bp_full_translation_complete(jid,token,rev,p,true);
 IF answer->>'kind'<>'superseded' THEN RAISE EXCEPTION 'stale source completed'; END IF;
 IF public.bp_full_translation_enqueue(story)<>0 THEN RAISE EXCEPTION 'stale article requeued'; END IF;
 UPDATE public.buildpulse_story_articles SET body_markdown='Corrected fixture body',published_at=now() WHERE id=article;
 IF public.bp_full_translation_enqueue(story)<>0 THEN RAISE EXCEPTION 'correction without reverification queued'; END IF;
 UPDATE public.buildpulse_stories SET verified_at=now() WHERE id=story;
 IF public.bp_full_translation_enqueue(story)<>25 THEN RAISE EXCEPTION 'corrected revision fanout failed'; END IF;
 IF (SELECT count(*) FROM public.buildpulse_full_translation_versions)<>1 THEN RAISE EXCEPTION 'prior version lost'; END IF;
 RAISE NOTICE 'Sequential translation queue fixture passed';
END $$;
ROLLBACK;
-- The fixture schema remains in this disposable database. Do not run on a shared database.
