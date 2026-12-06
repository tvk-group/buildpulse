\set ON_ERROR_STOP on
-- Isolated disposable database only. Fixture roles must exist.
DO $$ BEGIN
 IF current_database() !~ '^buildpulse_ai_budget_test_[a-z0-9_]+$' OR to_regclass('public.buildpulse_ai_budgets') IS NOT NULL
 THEN RAISE EXCEPTION 'Refusing to use an existing or non-disposable database'; END IF;
END $$;
CREATE TABLE public.buildpulse_ai_budgets(task text PRIMARY KEY,daily_token_limit bigint,daily_request_limit integer,enabled boolean NOT NULL DEFAULT true,updated_at timestamptz DEFAULT now());
CREATE TABLE public.buildpulse_ai_usage_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),task text NOT NULL,provider text NOT NULL,model text NOT NULL,status text NOT NULL CHECK(status IN ('success','failure')),input_tokens bigint,output_tokens bigint,total_tokens bigint,duration_ms integer NOT NULL,attempt integer NOT NULL,error_code text,prompt_key text,prompt_version integer,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,UPDATE ON public.buildpulse_ai_budgets TO service_role;
GRANT SELECT,INSERT ON public.buildpulse_ai_usage_events TO service_role;
\ir ../candidates/ai-budget-reservation.sql
\ir ../candidates/ai-budget-reservation-metrics.sql
BEGIN;
INSERT INTO public.buildpulse_ai_budgets(task,daily_token_limit,daily_request_limit,enabled) VALUES
 ('news_draft',1000,3,true),('localize',1000,5,true),('ops',1000,5,false),('summarize',100,5,true),('seo',NULL,1,true);
INSERT INTO public.buildpulse_ai_usage_events(task,provider,model,status,total_tokens,duration_ms,attempt) VALUES('localize','local','fixture','failure',NULL,1,1);
SET LOCAL ROLE service_role;
DO $$
DECLARE a jsonb;b jsonb;c jsonb;rid uuid;rid2 uuid; event_count bigint;
BEGIN
 IF has_function_privilege('anon','public.bp_ai_reserve(text,text,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.bp_ai_settle(uuid,text,text,bigint,bigint,bigint,integer,integer,text,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'public reservation RPC grant'; END IF;
 IF public.bp_ai_reserve('ops','local',100)->>'code'<>'budget_disabled' THEN RAISE EXCEPTION 'disabled budget admitted'; END IF;
 IF public.bp_ai_reserve('localize','local',100)->>'code'<>'token_limit_or_unknown_usage' THEN RAISE EXCEPTION 'unknown legacy usage admitted'; END IF;
 a:=public.bp_ai_reserve('news_draft','local',600);rid:=(a->>'id')::uuid;
 IF a->>'kind'<>'reserved' OR rid IS NULL THEN RAISE EXCEPTION 'reservation failed'; END IF;
 IF public.bp_ai_reserve('news_draft','local',401)->>'kind'<>'denied' THEN RAISE EXCEPTION 'outstanding reservation ignored'; END IF;
 b:=public.bp_ai_settle(rid,'fixture','success',100,100,200,10,1,NULL,NULL,NULL);
 IF b->>'kind'<>'settled' OR (b->>'charged_tokens')::bigint<>200 THEN RAISE EXCEPTION 'settlement failed'; END IF;
 c:=public.bp_ai_settle(rid,'fixture','success',100,100,200,10,1,NULL,NULL,NULL);
 IF c->>'kind'<>'already_settled' OR c->>'usage_event_id'<>b->>'usage_event_id' THEN RAISE EXCEPTION 'settlement replay failed'; END IF;
 SELECT count(*) INTO event_count FROM public.buildpulse_ai_usage_events WHERE task='news_draft';
 IF event_count<>1 THEN RAISE EXCEPTION 'duplicate usage event'; END IF;
 a:=public.bp_ai_reserve('news_draft','local',800);rid2:=(a->>'id')::uuid;
 IF a->>'kind'<>'reserved' THEN RAISE EXCEPTION 'unused reservation not released'; END IF;
 b:=public.bp_ai_settle(rid2,'fixture','failure',NULL,NULL,NULL,10,1,'provider_timeout',NULL,NULL);
 IF (b->>'charged_tokens')::bigint<>800 THEN RAISE EXCEPTION 'uncertain failure refunded'; END IF;
 IF public.bp_ai_reserve('news_draft','local',1)->>'kind'<>'denied' THEN RAISE EXCEPTION 'conservative charge ignored'; END IF;
 a:=public.bp_ai_reserve('summarize','local',90);
 b:=public.bp_ai_settle((a->>'id')::uuid,'fixture','success',60,60,120,10,1,NULL,NULL,NULL);
 IF b->>'over_reservation'<>'true' OR (b->>'charged_tokens')::bigint<>120 THEN RAISE EXCEPTION 'overage not recorded'; END IF;
 IF public.bp_ai_reserve('summarize','local',1)->>'kind'<>'denied' THEN RAISE EXCEPTION 'overage not enforced'; END IF;
 a:=public.bp_ai_reserve('seo','local',100);
 IF a->>'kind'<>'reserved' OR public.bp_ai_reserve('seo','local',1)->>'code'<>'request_limit' THEN RAISE EXCEPTION 'request count not reserved'; END IF;
 a:=public.bp_ai_reservation_metrics();
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a->'tasks') q WHERE q->>'task'='news_draft' AND (q->>'reservation_count')::int=2 AND (q->>'reserved_or_charged_tokens')::int=1000 AND (q->>'outstanding')::int=0) THEN RAISE EXCEPTION 'reservation metrics inconsistent'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a->'tasks') q WHERE q->>'task'='summarize' AND (q->>'over_reservation_count')::int=1) THEN RAISE EXCEPTION 'overage metrics inconsistent'; END IF;
 RAISE NOTICE 'Sequential AI reservation fixture passed';
END $$;
RESET ROLE;
ROLLBACK;
