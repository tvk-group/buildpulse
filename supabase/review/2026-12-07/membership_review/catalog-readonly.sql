-- Read-only preflight to run only after the operational hold is lifted and the
-- intended database is available. It returns metadata, no application row data.
begin read only;
select current_database() as database_name,
       version() as postgres_version,
       current_user as execution_role;

select n.nspname as schema_name,
       p.oid::regprocedure::text as signature,
       p.proowner::regrole::text as owner,
       p.prosecdef as security_definer,
       p.provolatile as volatility,
       p.proconfig as function_settings,
       md5(p.prosrc) as function_body_md5,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','private')
  and p.proname in (
    'buildpulse_social_create_conversation','buildpulse_social_create_conversation_impl',
    'buildpulse_social_add_member','buildpulse_social_add_member_impl',
    'buildpulse_social_member_role','buildpulse_list_own_sessions',
    'buildpulse_list_own_sessions_impl')
order by n.nspname,p.proname;

select has_schema_privilege('authenticated','private','USAGE') as authenticated_usage,
       has_schema_privilege('authenticated','private','CREATE') as authenticated_create,
       has_schema_privilege('anon','private','USAGE') as anonymous_usage;

select tablename,policyname,cmd,roles,qual,with_check
from pg_policies
where schemaname='public'
 and tablename in ('buildpulse_social_conversations','buildpulse_social_members','buildpulse_social_messages')
order by tablename,policyname;

select c.oid::regclass::text as relation,
       c.relrowsecurity as rls_enabled,c.relforcerowsecurity as rls_forced,
       has_table_privilege('authenticated',c.oid,'SELECT') as authenticated_select,
       has_table_privilege('authenticated',c.oid,'INSERT') as authenticated_insert,
       has_table_privilege('authenticated',c.oid,'UPDATE') as authenticated_update,
       has_table_privilege('authenticated',c.oid,'DELETE') as authenticated_delete
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public'
 and c.relname in ('buildpulse_social_conversations','buildpulse_social_members','buildpulse_social_messages');

-- This setting may be absent because API configuration can be held outside
-- PostgreSQL. A NULL result does NOT establish that private is not exposed.
select current_setting('pgrst.db_schemas',true) as session_exposed_schemas;
select d.datname, r.rolname, config
from pg_db_role_setting s
left join pg_database d on d.oid=s.setdatabase
left join pg_roles r on r.oid=s.setrole
cross join lateral unnest(s.setconfig) config
where config like 'pgrst.db_schemas=%';
rollback;
