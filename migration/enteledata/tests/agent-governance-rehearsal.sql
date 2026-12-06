\set ON_ERROR_STOP on
-- Fresh disposable PostgreSQL 14+ fixture only; precreate fixture roles.
DO $$ BEGIN
 IF current_database() !~ '^buildpulse_agent_governance_test_[a-z0-9_]+$' OR to_regclass('public.buildpulse_agents') IS NOT NULL
 THEN RAISE EXCEPTION 'Refusing non-disposable or existing BuildPulse database'; END IF;
END $$;
CREATE TABLE public.buildpulse_agents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text UNIQUE,name text,domain text,enabled boolean,autonomy_level text);
CREATE TABLE public.buildpulse_agent_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),agent_id uuid REFERENCES public.buildpulse_agents(id),trigger_type text,triggered_by uuid,status text,summary text,proposed_actions jsonb DEFAULT '[]',executed_actions jsonb DEFAULT '[]',started_at timestamptz,finished_at timestamptz,created_at timestamptz DEFAULT now());
CREATE TABLE public.buildpulse_agent_approvals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid REFERENCES public.buildpulse_agent_runs(id),action_key text,risk_level text,state text DEFAULT 'pending',requested_at timestamptz DEFAULT now(),decided_at timestamptz,decided_by uuid,notes text,UNIQUE(run_id,action_key));
CREATE TABLE public.buildpulse_agent_schedules(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),agent_id uuid REFERENCES public.buildpulse_agents(id),enabled boolean,cadence text,input_template text,next_run_at timestamptz,claimed_at timestamptz,claim_token uuid,last_run_at timestamptz,last_run_status text,updated_at timestamptz);
CREATE TABLE public.buildpulse_workforce_profiles(user_id uuid PRIMARY KEY,status text);
CREATE TABLE public.role_assignments(user_id uuid,role text,revoked_at timestamptz,expires_at timestamptz);
CREATE TABLE public.buildpulse_workforce_audit_log(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_user_id uuid,action text,resource_type text,resource_id text,metadata jsonb CHECK(metadata->>'notes' IS DISTINCT FROM 'fixture audit failure'));
CREATE TABLE public.buildpulse_stories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),content_hash text);
GRANT SELECT,INSERT,UPDATE ON public.buildpulse_agents,public.buildpulse_agent_runs,public.buildpulse_agent_approvals,public.buildpulse_agent_schedules,public.buildpulse_workforce_audit_log TO service_role;
GRANT SELECT ON public.buildpulse_workforce_profiles,public.role_assignments,public.buildpulse_stories TO service_role;
GRANT USAGE,SELECT ON SEQUENCE public.buildpulse_workforce_audit_log_id_seq TO service_role;
\ir ../candidates/agent-review-atomic.sql
\ir ../candidates/agent-run-admission.sql
\ir ../candidates/agent-evidence-metrics.sql
\ir ../candidates/agent-review-list.sql
\ir ../candidates/agent-claim-backpressure.sql
BEGIN;
INSERT INTO public.buildpulse_agents(id,code,name,domain,enabled,autonomy_level) VALUES
 ('10000000-0000-4000-8000-000000000001','desk-ai','AI desk','editorial',true,'draft'),
 ('10000000-0000-4000-8000-000000000002','platform-ops','Platform','operations',true,'execute_low_risk');
INSERT INTO public.buildpulse_workforce_profiles VALUES('10000000-0000-4000-8000-000000000003','active'),('10000000-0000-4000-8000-000000000004','active');
INSERT INTO public.role_assignments VALUES('10000000-0000-4000-8000-000000000003','admin',NULL,NULL),('10000000-0000-4000-8000-000000000004','editorial',NULL,NULL);
INSERT INTO public.buildpulse_agent_schedules(agent_id,enabled,cadence,input_template,next_run_at) SELECT id,true,'hourly','{}',now()-interval '1 hour' FROM public.buildpulse_agents;
INSERT INTO public.buildpulse_stories(content_hash) VALUES('a'),('a'),('b'),(NULL),(' ');
SET LOCAL ROLE service_role;
DO $$
DECLARE x jsonb;y jsonb;metrics jsonb;rid uuid;pid uuid;rev text; count_claims int;
 admin constant uuid:='10000000-0000-4000-8000-000000000003';editor constant uuid:='10000000-0000-4000-8000-000000000004';
BEGIN
 IF has_function_privilege('anon','public.bp_agent_decide(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege('authenticated','public.bp_agent_begin_run(text,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'public agent RPC permission'; END IF;
 IF public.bp_agent_begin_run('desk-ai','workforce',editor)->>'kind'<>'forbidden' THEN RAISE EXCEPTION 'unauthorized manual admission'; END IF;
 x:=public.bp_agent_begin_run('desk-ai','workforce',admin);rid:=(x->>'runId')::uuid;
 IF x->>'kind'<>'started' OR rid IS NULL THEN RAISE EXCEPTION 'admission failed'; END IF;
 IF public.bp_agent_begin_run('desk-ai','schedule',NULL)->>'kind'<>'blocked' THEN RAISE EXCEPTION 'concurrent work not blocked'; END IF;
 x:=public.bp_agent_save_proposal(rid,'Fixture proposal','fixture','fixture-model','medium');pid:=(x->>'approvalId')::uuid;
 IF x->>'kind'<>'proposal_saved' OR x->>'executed'<>'false' THEN RAISE EXCEPTION 'proposal receipt invalid'; END IF;
 IF public.bp_agent_save_proposal(rid,'Second proposal','fixture','fixture-model','medium')->>'kind'<>'not_running' THEN RAISE EXCEPTION 'proposal overwritten'; END IF;
 IF public.bp_agent_review_detail(pid,editor)->>'kind'<>'forbidden' THEN RAISE EXCEPTION 'unauthorized review'; END IF;
 x:=public.bp_agent_review_list(admin,NULL,NULL,NULL,25);
 IF jsonb_array_length(x->'items')<>1 THEN RAISE EXCEPTION 'inventory count wrong'; END IF;
 x:=public.bp_agent_review_detail(pid,admin);rev:=x->>'revision';
 IF x->>'kind'<>'reviewable' OR rev IS NULL THEN RAISE EXCEPTION 'review detail missing'; END IF;
 IF public.bp_agent_decide(pid,admin,repeat('0',64),'approve','Wrong revision')->>'kind'<>'revision_changed' THEN RAISE EXCEPTION 'stale revision accepted'; END IF;
 IF public.bp_agent_decide(pid,admin,rev,'expire','Fresh proposal')->>'kind'<>'not_expirable' THEN RAISE EXCEPTION 'fresh proposal expired'; END IF;
 BEGIN
  PERFORM public.bp_agent_decide(pid,admin,rev,'reject','fixture audit failure');
  RAISE EXCEPTION 'audit failure did not roll back';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM public.buildpulse_agent_approvals WHERE id=pid AND state='pending') OR NOT EXISTS(SELECT 1 FROM public.buildpulse_agent_runs WHERE id=rid AND status='awaiting_approval') THEN RAISE EXCEPTION 'partial decision survived audit rollback'; END IF;
 SELECT count(*) INTO count_claims FROM public.buildpulse_claim_due_agent_schedules(5) c WHERE c.agent_code='desk-ai';
 IF count_claims<>0 THEN RAISE EXCEPTION 'schedule bypassed unresolved work'; END IF;
 UPDATE public.buildpulse_agent_approvals SET requested_at=now()-interval '8 days' WHERE id=pid;
 x:=public.bp_agent_review_detail(pid,admin);rev:=x->>'revision';
 y:=public.bp_agent_decide(pid,admin,rev,'expire','Fixture expiry reason');
 IF y->>'state'<>'expired' OR y->>'runState'<>'cancelled' OR y->>'executed'<>'false' THEN RAISE EXCEPTION 'expiry incorrect'; END IF;
 IF (SELECT count(*) FROM public.buildpulse_agent_approvals WHERE id=pid)<>1 THEN RAISE EXCEPTION 'expired proposal deleted'; END IF;
 x:=public.bp_agent_begin_run('desk-ai','workforce',admin);rid:=(x->>'runId')::uuid;
 IF x->>'kind'<>'started' THEN RAISE EXCEPTION 'closed proposal did not unblock agent'; END IF;
 x:=public.bp_agent_save_proposal(rid,'New fixture proposal','fixture','fixture-model','high');pid:=(x->>'approvalId')::uuid;
 rev:=public.bp_agent_review_detail(pid,admin)->>'revision';
 y:=public.bp_agent_decide(pid,admin,rev,'approve','Review only');
 IF y->>'state'<>'approved' OR y->>'executed'<>'false' THEN RAISE EXCEPTION 'approved result falsely executed'; END IF;
 IF public.bp_agent_begin_run('desk-ai','schedule',NULL)->>'kind'<>'blocked' THEN RAISE EXCEPTION 'unexecuted approved work ignored'; END IF;
 IF public.bp_agent_decide(pid,admin,rev,'reject','Repeated decision')->>'kind'<>'not_reviewable' THEN RAISE EXCEPTION 'final decision overwritten'; END IF;
 metrics:=public.bp_agent_approval_metrics();
 IF (metrics->>'pending')::int<>0 OR (metrics->>'approved_unexecuted')::int<>1 THEN RAISE EXCEPTION 'approval metrics wrong'; END IF;
 metrics:=public.bp_agent_duplicate_metrics();
 IF (metrics->>'hashed_story_rows')::int<>3 OR (metrics->>'duplicate_hash_groups')::int<>1 OR (metrics->>'rows_in_duplicate_hash_groups')::int<>2 THEN RAISE EXCEPTION 'duplicate observation wrong'; END IF;
 RAISE NOTICE 'Agent governance sequential fixture passed';
END $$;
RESET ROLE;
ROLLBACK;
