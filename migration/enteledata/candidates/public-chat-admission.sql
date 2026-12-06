-- Candidate: activate only after isolated rehearsal and owner-approved budget.
BEGIN;
INSERT INTO public.buildpulse_ai_budgets(task,daily_token_limit,daily_request_limit,enabled)
VALUES('public_chat',100000,100,false) ON CONFLICT(task) DO NOTHING;
CREATE TABLE public.buildpulse_public_chat_windows(
 bucket text NOT NULL CHECK(bucket ~ '^[a-f0-9]{64}$'),
 minute_start timestamptz NOT NULL,
 requests integer NOT NULL CHECK(requests BETWEEN 1 AND 120),
 PRIMARY KEY(bucket,minute_start)
);
CREATE INDEX bp_chat_window_expiry ON public.buildpulse_public_chat_windows(minute_start);
ALTER TABLE public.buildpulse_public_chat_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buildpulse_public_chat_windows FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.buildpulse_public_chat_windows TO service_role;
CREATE FUNCTION public.bp_public_chat_admit(p_bucket text,p_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE n integer; minute timestamptz:=date_trunc('minute',clock_timestamp());
BEGIN
 IF p_bucket IS NULL OR p_bucket !~ '^[a-f0-9]{64}$' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'invalid_chat_admission'; END IF;
 INSERT INTO public.buildpulse_public_chat_windows(bucket,minute_start,requests)
 VALUES(p_bucket,minute,1)
 ON CONFLICT(bucket,minute_start) DO UPDATE SET requests=buildpulse_public_chat_windows.requests+1
 WHERE buildpulse_public_chat_windows.requests<p_limit RETURNING requests INTO n;
 RETURN n IS NOT NULL;
END $$;
CREATE FUNCTION public.bp_public_chat_prune()
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE n integer;
BEGIN
 WITH expired AS (SELECT bucket,minute_start FROM public.buildpulse_public_chat_windows
 WHERE minute_start<now()-interval '24 hours' ORDER BY minute_start LIMIT 1000 FOR UPDATE SKIP LOCKED)
 DELETE FROM public.buildpulse_public_chat_windows w USING expired e WHERE w.bucket=e.bucket AND w.minute_start=e.minute_start;
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.bp_public_chat_admit(text,integer),public.bp_public_chat_prune() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_public_chat_admit(text,integer),public.bp_public_chat_prune() TO service_role;
COMMIT;
