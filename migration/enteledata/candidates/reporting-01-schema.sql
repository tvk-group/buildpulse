-- Engineering candidate only: apply to isolated restored PostgreSQL/EnteleDATA.
-- Depends on story-correction-history.sql for optional corrected-article persistence.
BEGIN;
CREATE TABLE public.buildpulse_reporting_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 story_id uuid NOT NULL REFERENCES public.buildpulse_stories(id),
 snapshot_key text NOT NULL CHECK(snapshot_key ~ '^[a-f0-9]{64}$'),
 history_enabled boolean NOT NULL DEFAULT false,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','retry','completed','skipped','superseded','dead')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 lease_token uuid, lease_until timestamptz,
 available_at timestamptz NOT NULL DEFAULT now(),
 result_article_id uuid REFERENCES public.buildpulse_story_articles(id),
 last_code text CHECK(last_code IS NULL OR last_code ~ '^[a-z][a-z0-9_]{0,79}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(story_id,snapshot_key),
 CHECK((state='running' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (state<>'running' AND lease_token IS NULL AND lease_until IS NULL)),
 CHECK((state='completed')=(result_article_id IS NOT NULL))
);
CREATE INDEX bp_reporting_due ON public.buildpulse_reporting_jobs(available_at,created_at,id) WHERE state IN ('queued','retry');
CREATE INDEX bp_reporting_expiry ON public.buildpulse_reporting_jobs(lease_until,id) WHERE state='running';
CREATE TABLE public.buildpulse_reporting_scan (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 after_story_id uuid,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.buildpulse_reporting_scan(singleton) VALUES(true);
ALTER TABLE public.buildpulse_reporting_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buildpulse_reporting_scan ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buildpulse_reporting_jobs,public.buildpulse_reporting_scan FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.buildpulse_reporting_jobs,public.buildpulse_reporting_scan TO service_role;
COMMIT;
