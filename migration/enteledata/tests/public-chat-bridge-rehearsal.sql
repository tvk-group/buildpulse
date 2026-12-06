\set ON_ERROR_STOP on
-- Run only against a new disposable PostgreSQL database with fixture roles.
DO $$ BEGIN
 IF current_database() !~ '^buildpulse_chat_bridge_test_[a-z0-9_]+$'
 OR to_regclass('public.buildpulse_ai_budgets') IS NOT NULL
 OR to_regclass('public.buildpulse_public_chat_windows') IS NOT NULL
 OR to_regclass('public.buildpulse_legacy_editorial_leases') IS NOT NULL
 THEN RAISE EXCEPTION 'Refusing to use existing or non-disposable database'; END IF;
END $$;
CREATE TABLE public.buildpulse_ai_budgets(task text PRIMARY KEY,daily_token_limit bigint,daily_request_limit integer,enabled boolean NOT NULL DEFAULT true);
GRANT SELECT ON public.buildpulse_ai_budgets TO service_role;
\ir ../candidates/public-chat-admission.sql
\ir ../candidates/legacy-editorial-leases.sql
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE a uuid;b uuid;bucket constant text:=repeat('a',64);
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_ai_budgets WHERE task='public_chat' AND enabled=false AND daily_token_limit>0 AND daily_request_limit>0) THEN RAISE EXCEPTION 'public chat budget is not initially disabled and bounded'; END IF;
 IF has_function_privilege('anon','public.bp_public_chat_admit(text,integer)','EXECUTE') OR has_function_privilege('authenticated','public.bp_claim_legacy_editorial(text)','EXECUTE') THEN RAISE EXCEPTION 'public RPC grant'; END IF;
 IF has_table_privilege('anon','public.buildpulse_public_chat_windows','SELECT') OR has_table_privilege('authenticated','public.buildpulse_legacy_editorial_leases','UPDATE') THEN RAISE EXCEPTION 'public table grant'; END IF;
 IF NOT public.bp_public_chat_admit(bucket,2) OR NOT public.bp_public_chat_admit(bucket,2) OR public.bp_public_chat_admit(bucket,2) THEN RAISE EXCEPTION 'shared minute budget not enforced'; END IF;
 IF NOT public.bp_public_chat_admit(repeat('b',64),2) THEN RAISE EXCEPTION 'independent test bucket blocked'; END IF;
 INSERT INTO public.buildpulse_public_chat_windows VALUES(bucket,date_trunc('minute',now()-interval '2 days'),1);
 IF public.bp_public_chat_prune()<>1 THEN RAISE EXCEPTION 'retention prune failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.buildpulse_public_chat_windows WHERE minute_start<now()-interval '24 hours') THEN RAISE EXCEPTION 'expired bucket retained'; END IF;
 BEGIN
  PERFORM public.bp_public_chat_admit('invalid',2);
  RAISE EXCEPTION 'invalid bucket accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid_chat_admission' THEN RAISE; END IF; END;
 a:=public.bp_claim_legacy_editorial('localization');
 IF a IS NULL OR public.bp_claim_legacy_editorial('localization') IS NOT NULL THEN RAISE EXCEPTION 'exclusive lane claim failed'; END IF;
 b:=public.bp_claim_legacy_editorial('technology');
 IF b IS NULL OR b=a THEN RAISE EXCEPTION 'independent lane claim failed'; END IF;
 IF public.bp_renew_legacy_editorial('localization',b) OR public.bp_release_legacy_editorial('localization',b) THEN RAISE EXCEPTION 'wrong token authorized'; END IF;
 IF NOT public.bp_renew_legacy_editorial('localization',a) THEN RAISE EXCEPTION 'valid token renewal failed'; END IF;
 UPDATE public.buildpulse_legacy_editorial_leases SET lease_until=clock_timestamp()-interval '1 minute' WHERE lane='localization';
 b:=public.bp_claim_legacy_editorial('localization');
 IF b IS NULL OR b=a THEN RAISE EXCEPTION 'expired lane not reclaimed'; END IF;
 IF public.bp_release_legacy_editorial('localization',a) THEN RAISE EXCEPTION 'stale holder released current lease'; END IF;
 IF NOT public.bp_release_legacy_editorial('localization',b) OR public.bp_release_legacy_editorial('localization',b) THEN RAISE EXCEPTION 'release fencing failed'; END IF;
 RAISE NOTICE 'Sequential public chat and legacy editorial bridge fixture passed';
END $$;
RESET ROLE;
ROLLBACK;
