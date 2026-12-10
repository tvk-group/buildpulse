-- Metadata only. Run against the approved target after it is available.
-- Does not restore a project, execute application functions, or read customer rows.
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '2s';

-- Each child query in the interaction route uses a PostgREST inner relationship.
-- Both relations must be present, validated, and discoverable in its schema cache.
with expected(child_table) as (
  values ('buildpulse_social_comments'), ('buildpulse_social_reactions')
)
select expected.child_table,
       to_regclass('public.' || expected.child_table) is not null as table_exists,
       exists (
         select 1 from pg_constraint fk
         join pg_attribute child_column
           on child_column.attrelid = fk.conrelid and child_column.attnum = fk.conkey[1]
         join pg_attribute parent_column
           on parent_column.attrelid = fk.confrelid and parent_column.attnum = fk.confkey[1]
         where fk.contype = 'f' and fk.convalidated
           and fk.conrelid = to_regclass('public.' || expected.child_table)
           and fk.confrelid = to_regclass('public.buildpulse_social_posts')
           and cardinality(fk.conkey) = 1 and cardinality(fk.confkey) = 1
           and child_column.attname = 'post_id' and parent_column.attname = 'id'
       ) as validated_post_id_foreign_key
from expected order by child_table;

select c.relname, c.relrowsecurity, c.relforcerowsecurity,
       has_table_privilege('authenticated', c.oid, 'SELECT') as authenticated_select,
       has_table_privilege('authenticated', c.oid, 'INSERT') as authenticated_insert,
       has_table_privilege('authenticated', c.oid, 'UPDATE') as authenticated_update,
       has_table_privilege('service_role', c.oid, 'SELECT') as service_select
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in (
  'buildpulse_account_deletion_requests', 'buildpulse_social_messages',
  'buildpulse_social_conversations', 'buildpulse_social_members',
  'buildpulse_social_posts', 'buildpulse_social_comments',
  'buildpulse_social_reactions', 'buildpulse_social_profiles'
) order by c.relname;

select t.tgrelid::regclass::text as relation, t.tgname, t.tgenabled,
       t.tgfoid::regprocedure::text as function, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
where not t.tgisinternal and t.tgrelid in (
  to_regclass('public.buildpulse_account_deletion_requests'),
  to_regclass('public.buildpulse_social_messages')
) order by relation, t.tgname;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public' and tablename in (
  'buildpulse_account_deletion_requests', 'buildpulse_social_messages',
  'buildpulse_social_profiles', 'buildpulse_social_members',
  'buildpulse_social_conversations'
) order by tablename, policyname;

-- Database-visible settings alone do not prove the effective API exposure list.
select current_setting('pgrst.db_schemas', true) as database_visible_api_schemas,
       current_setting('transaction_isolation') as query_isolation,
       current_setting('server_version') as server_version;
rollback;
