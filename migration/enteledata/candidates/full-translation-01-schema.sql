-- REVIEW CANDIDATE: isolated EnteleDATA/PostgreSQL rehearsal only.
-- Do not add to an automatic production migration pipeline before qualification.
BEGIN;
CREATE TABLE public.buildpulse_full_translation_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 story_id uuid NOT NULL REFERENCES public.buildpulse_stories(id),
 article_id uuid NOT NULL REFERENCES public.buildpulse_story_articles(id),
 snapshot_key text NOT NULL CHECK(snapshot_key ~ '^[a-f0-9]{64}$'),
 locale text NOT NULL CHECK(locale IN ('en','de','fr','tr','es','it','pt','ru','pl','nl','sv','no','fi','da','ro','hu','cs','el','bg','uk','zh','ja','ko','ar','hi')),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','retry','completed','dead','superseded')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 available_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid, lease_until timestamptz,
 last_error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(article_id,snapshot_key,locale),
 CHECK((state='running')=(lease_token IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK(state='running' OR (lease_token IS NULL AND lease_until IS NULL))
);
CREATE INDEX bp_full_translation_due ON public.buildpulse_full_translation_jobs(available_at,created_at,id) WHERE state IN ('queued','retry');
CREATE INDEX bp_full_translation_lease ON public.buildpulse_full_translation_jobs(lease_until,id) WHERE state='running';
CREATE TABLE public.buildpulse_full_translation_versions (
 job_id uuid PRIMARY KEY REFERENCES public.buildpulse_full_translation_jobs(id),
 story_id uuid NOT NULL REFERENCES public.buildpulse_stories(id),
 article_id uuid NOT NULL REFERENCES public.buildpulse_story_articles(id),
 locale text NOT NULL,
 article_revision text NOT NULL CHECK(article_revision ~ '^[a-f0-9]{64}$'),
 release_state text NOT NULL DEFAULT 'review' CHECK(release_state IN ('review','approved','rejected')),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 release_mode text NOT NULL CHECK(release_mode IN ('human_review_required','automated_machine_translation','human_reviewed')),
 reviewed_by uuid, reviewed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(article_id,article_revision,locale),
 CHECK(release_state<>'approved' OR (reviewed_at IS NOT NULL AND release_mode IN ('automated_machine_translation','human_reviewed')))
);
CREATE INDEX bp_full_translation_public ON public.buildpulse_full_translation_versions(story_id,locale,article_revision) WHERE release_state='approved';
CREATE TABLE public.buildpulse_full_translation_scan (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 after_story_id uuid,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.buildpulse_full_translation_scan(singleton) VALUES(true);
ALTER TABLE public.buildpulse_full_translation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buildpulse_full_translation_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buildpulse_full_translation_scan ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buildpulse_full_translation_jobs,public.buildpulse_full_translation_versions,public.buildpulse_full_translation_scan FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.buildpulse_full_translation_jobs,public.buildpulse_full_translation_versions,public.buildpulse_full_translation_scan TO service_role;
COMMIT;
