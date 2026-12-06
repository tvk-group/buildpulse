-- Isolated qualification only. Serialize legacy bridge calls until durable queues own the lanes.
BEGIN;
CREATE TABLE public.buildpulse_legacy_editorial_leases(
 lane text PRIMARY KEY CHECK(lane IN ('localization','technology')),
 lease_token uuid,
 lease_until timestamptz,
 CHECK((lease_token IS NULL)=(lease_until IS NULL))
);
INSERT INTO public.buildpulse_legacy_editorial_leases(lane) VALUES('localization'),('technology');
ALTER TABLE public.buildpulse_legacy_editorial_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buildpulse_legacy_editorial_leases FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,UPDATE ON public.buildpulse_legacy_editorial_leases TO service_role;
CREATE FUNCTION public.bp_claim_legacy_editorial(p_lane text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE token uuid:=gen_random_uuid(); result uuid;
BEGIN
 UPDATE public.buildpulse_legacy_editorial_leases
 SET lease_token=token,lease_until=clock_timestamp()+interval '15 minutes'
 WHERE lane=p_lane AND (lease_until IS NULL OR lease_until<=clock_timestamp())
 RETURNING lease_token INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.bp_renew_legacy_editorial(p_lane text,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.buildpulse_legacy_editorial_leases
 SET lease_until=clock_timestamp()+interval '15 minutes'
 WHERE lane=p_lane AND lease_token=p_token AND lease_until>clock_timestamp();
 RETURN FOUND;
END $$;
CREATE FUNCTION public.bp_release_legacy_editorial(p_lane text,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.buildpulse_legacy_editorial_leases SET lease_token=NULL,lease_until=NULL
 WHERE lane=p_lane AND lease_token=p_token;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.bp_claim_legacy_editorial(text),public.bp_renew_legacy_editorial(text,uuid),public.bp_release_legacy_editorial(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bp_claim_legacy_editorial(text),public.bp_renew_legacy_editorial(text,uuid),public.bp_release_legacy_editorial(text,uuid) TO service_role;
COMMIT;
