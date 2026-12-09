-- Synthetic, local-only fixture. Never install in a hosted database.
begin;
do $$ begin
  if current_user <> 'postgres' or session_user <> 'postgres' then
    raise exception 'fixture requires postgres owner distinct from browser roles';
  end if;
  if current_database() !~ '^tvk_test_[a-z0-9_]+$' then
    raise exception 'fixture requires a tvk_test_ database';
  end if;
  if inet_server_addr() is not null and inet_server_addr() not in ('127.0.0.1'::inet, '::1'::inet) then
    raise exception 'fixture refuses non-loopback database';
  end if;
  -- Reject pre-existing application objects before any fixture DDL or role creation.
  if exists (
    select 1 from pg_namespace
    where nspname not in ('pg_catalog','information_schema','pg_toast','public')
  ) or exists (
    select 1 from pg_depend
    where refclassid = 'pg_namespace'::regclass
      and refobjid = 'public'::regnamespace
  ) or exists (
    select 1 from pg_extension where extname <> 'plpgsql'
  ) or exists (
    select 1 from pg_event_trigger
  ) then
    raise exception 'fixture requires a pristine disposable database';
  end if;
  if exists (
    select 1 from pg_roles where rolname in ('authenticated','anon')
      and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb
           or rolreplication or rolcanlogin or pg_has_role(oid, 'postgres', 'MEMBER'))
  ) then
    raise exception 'existing browser roles must be unprivileged NOLOGIN roles without fixture-owner membership';
  end if;
end $$;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create schema private;
revoke all on schema private from public;
grant usage on schema auth, public to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
create table auth.users(id uuid primary key);
create table auth.sessions(
 id uuid primary key,user_id uuid not null references auth.users(id),
 created_at timestamptz,updated_at timestamptz,refreshed_at timestamp,
 user_agent text,ip inet,aal text,not_after timestamptz
);
insert into auth.users(id)
select ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,8) i;
commit;
