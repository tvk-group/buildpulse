\set ON_ERROR_STOP on
-- Run only in a fresh disposable PostgreSQL 14+ database with fixture roles.
DO $$
BEGIN
 IF current_database() !~ '^buildpulse_reporting_test_[a-z0-9_]+$' OR to_regclass('public.buildpulse_stories') IS NOT NULL
 THEN RAISE EXCEPTION 'Refusing to run on a non-disposable or existing BuildPulse database'; END IF;
END $$;
CREATE TABLE public.buildpulse_stories(id uuid PRIMARY KEY,title text,summary text,verification_state text,publication_state text,verified_at timestamptz,verified_by text,canonical_source_url text,corrected_at timestamptz);
CREATE TABLE public.buildpulse_story_evidence(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),story_id uuid REFERENCES public.buildpulse_stories(id),source_url text,source_kind text,notes text);
CREATE TABLE public.buildpulse_story_articles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),story_id uuid UNIQUE REFERENCES public.buildpulse_stories(id),slug text UNIQUE,headline text,dek text,body_markdown text,key_facts jsonb,why_it_matters text,context text,evidence jsonb,generation_state text,generated_by text,generated_at timestamptz,reviewed_at timestamptz,published_at timestamptz,updated_at timestamptz,hero_image_url text,hero_image_source_url text,hero_image_attribution text,hero_image_rights_status text);
\ir ../candidates/story-correction-history.sql
\ir ../candidates/reporting-01-schema.sql
\ir ../candidates/reporting-02-scan.sql
\ir ../candidates/reporting-03-leases.sql
\ir ../candidates/reporting-04-completion.sql
\ir ../candidates/reporting-05-metrics.sql
BEGIN;
INSERT INTO public.buildpulse_stories VALUES
 ('10000000-0000-4000-8000-000000000001','Fixture headline',repeat('Verified fixture information. ',20),'verified','active',now()-interval '2 hours','fixture-editor','https://example.com/a',NULL),
 ('10000000-0000-4000-8000-000000000002','Sparse fixture','Short','verified','active',now()-interval '2 hours','fixture-editor','https://example.com/b',NULL),
 ('10000000-0000-4000-8000-000000000003','Retry fixture',repeat('Verified fixture information. ',20),'verified','active',now()-interval '2 hours','fixture-editor','https://example.com/c',NULL);
INSERT INTO public.buildpulse_story_evidence(story_id,source_url,source_kind) SELECT id,canonical_source_url,'primary' FROM public.buildpulse_stories;
DO $$
DECLARE x jsonb;j jsonb;receipt jsonb;metrics jsonb;draft jsonb; jid uuid;token uuid;article uuid;
 s constant uuid:='10000000-0000-4000-8000-000000000001';
 wrong constant uuid:='10000000-0000-4000-8000-000000000009';
BEGIN
 IF has_function_privilege('anon','public.bp_reporting_claim()','EXECUTE') OR has_function_privilege('authenticated','public.bp_reporting_complete(uuid,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'public reporting RPC grant'; END IF;
 IF has_table_privilege('anon','public.buildpulse_reporting_jobs','SELECT') OR NOT has_function_privilege('service_role','public.bp_reporting_metrics()','EXECUTE') THEN RAISE EXCEPTION 'reporting grant incorrect'; END IF;
 x:=public.bp_reporting_scan(1,false);
 IF (x->>'scanned')::int<>1 OR (x->>'enqueued')::int<>1 THEN RAISE EXCEPTION 'first scan failed'; END IF;
 x:=public.bp_reporting_scan(1,false);
 IF (x->>'scanned')::int<>1 OR (x->>'enqueued')::int<>0 THEN RAISE EXCEPTION 'sparse story admitted'; END IF;
 x:=public.bp_reporting_scan(1,false);
 IF (x->>'enqueued')::int<>1 THEN RAISE EXCEPTION 'scan cursor lost'; END IF;
 x:=public.bp_reporting_scan(1,false);
 IF (x->>'cycle_complete')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'scan cycle not complete'; END IF;
 x:=public.bp_reporting_scan(30,false);
 IF (x->>'enqueued')::int<>0 THEN RAISE EXCEPTION 'duplicate jobs admitted'; END IF;
 UPDATE public.buildpulse_reporting_jobs SET available_at=now()-interval '1 hour' WHERE story_id=s;
 j:=public.bp_reporting_claim();jid:=(j->>'job_id')::uuid;token:=(j->>'lease_token')::uuid;
 IF j->>'kind'<>'claimed' OR (j->>'story_id')::uuid<>s THEN RAISE EXCEPTION 'claim failed'; END IF;
 IF public.bp_reporting_renew(jid,wrong) OR NOT public.bp_reporting_renew(jid,token) THEN RAISE EXCEPTION 'lease fencing failed'; END IF;
 draft:=jsonb_build_object('headline','Original fixture report','dek','A sufficiently detailed report lead.','body_markdown','A fictional original report written for the disposable test.','key_facts','[]'::jsonb,'evidence',jsonb_build_array(jsonb_build_object('type','report_generation_v2','source_revision',repeat('a',64),'content_rights','original_reporting_only')));
 receipt:=public.bp_reporting_complete(jid,wrong,draft);
 IF receipt->>'kind'<>'lease_lost' THEN RAISE EXCEPTION 'wrong lease persisted'; END IF;
 receipt:=public.bp_reporting_complete(jid,token,draft);
 IF receipt->>'kind'<>'completed' THEN RAISE EXCEPTION 'completion failed'; END IF;
 article:=(receipt->>'article_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_story_articles WHERE id=article AND generation_state='review' AND published_at IS NULL) THEN RAISE EXCEPTION 'draft publication state wrong'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_reporting_jobs WHERE id=jid AND state='completed' AND result_article_id=article AND lease_token IS NULL) THEN RAISE EXCEPTION 'completion receipt missing'; END IF;
 j:=public.bp_reporting_claim();jid:=(j->>'job_id')::uuid;token:=(j->>'lease_token')::uuid;
 IF NOT public.bp_reporting_settle(jid,token,'provider_timeout','retry') THEN RAISE EXCEPTION 'retry not recorded'; END IF;
 UPDATE public.buildpulse_reporting_jobs SET available_at=now()-interval '1 hour',attempts=4 WHERE id=jid;
 j:=public.bp_reporting_claim();token:=(j->>'lease_token')::uuid;
 IF (j->>'attempt')::int<>5 THEN RAISE EXCEPTION 'last attempt incorrect'; END IF;
 IF NOT public.bp_reporting_settle(jid,token,'provider_timeout','retry') OR NOT EXISTS(SELECT 1 FROM public.buildpulse_reporting_jobs WHERE id=jid AND state='dead') THEN RAISE EXCEPTION 'retry cap failed'; END IF;
 UPDATE public.buildpulse_story_articles SET generation_state='published',published_at=now()-interval '1 hour',updated_at=now() WHERE id=article;
 UPDATE public.buildpulse_stories SET publication_state='corrected',corrected_at=now(),verified_at=now(),summary=repeat('Updated verified fixture information. ',20) WHERE id=s;
 PERFORM public.bp_reporting_scan(30,true);PERFORM public.bp_reporting_scan(30,true);
 j:=public.bp_reporting_claim();jid:=(j->>'job_id')::uuid;token:=(j->>'lease_token')::uuid;
 IF j->>'kind'<>'claimed' OR (j->>'story_id')::uuid<>s THEN RAISE EXCEPTION 'corrected revision not queued'; END IF;
 receipt:=public.bp_reporting_complete(jid,token,draft);
 IF receipt->>'kind'<>'completed' OR (receipt->>'article_id')::uuid<>article THEN RAISE EXCEPTION 'corrected article identity changed'; END IF;
 IF (SELECT count(*) FROM public.buildpulse_story_article_history WHERE article_id=article)<>1 THEN RAISE EXCEPTION 'prior article history missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_story_articles WHERE id=article AND generation_state='review' AND published_at IS NULL) THEN RAISE EXCEPTION 'corrected draft not staged'; END IF;
 metrics:=public.bp_reporting_metrics();
 IF (metrics->'states'->>'completed')::int<>2 OR (metrics->'states'->>'dead')::int<>1 THEN RAISE EXCEPTION 'metrics inconsistent'; END IF;
 RAISE NOTICE 'Sequential reporting queue fixture passed';
END $$;
ROLLBACK;
-- Fixture schema remains in this disposable database; no production connection is authorized.
