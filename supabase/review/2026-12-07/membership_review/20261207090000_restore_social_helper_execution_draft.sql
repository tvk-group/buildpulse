-- Draft only. Do not apply while the project migration hold is active.
-- Restore the specific privileges required by invoker wrappers and membership RLS.
-- Keep private outside Data API exposed schemas. Verify that separately before deployment.
-- No grants on private tables or other private functions are added here.
begin;
do $preflight$
begin
  if not has_schema_privilege('authenticated', 'private', 'USAGE') then
    raise exception 'authenticated_private_schema_usage_missing';
  end if;
  if has_schema_privilege('authenticated', 'private', 'CREATE') then
    raise exception 'authenticated_private_schema_create_not_allowed';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.oid in (
        'public.buildpulse_social_create_conversation(text,text,text[])'::regprocedure,
        'public.buildpulse_social_add_member(uuid,text,text)'::regprocedure,
        'public.buildpulse_list_own_sessions()'::regprocedure)
      and p.prosecdef
  ) then
    raise exception 'public_wrapper_must_remain_invoker';
  end if;
  -- This cannot certify a paused server. Stop if definitions differ from the
  -- reviewed source or from this idempotent repair; investigate drift first.
  if exists (
    select 1 from (values
      ('private.buildpulse_social_member_role(uuid)', array['c534d8be4372cc6f337b14b84f74fd1e'], 's', true),
      ('private.buildpulse_social_create_conversation_impl(text,text,text[])', array['aab4fef0cb43431b63721ab2b77da0fd','291e7115aaa284e9daa90d9125929e25'], 'v', true),
      ('private.buildpulse_social_add_member_impl(uuid,text,text)', array['fa9f34e39a2af084f58ddf71332f14d2'], 'v', true),
      ('private.buildpulse_list_own_sessions_impl()', array['4f25a6d7bcdac7241a25dd2fd57048bf'], 's', true),
      ('public.buildpulse_social_create_conversation(text,text,text[])', array['34d18b0e77a8c4c5d2421f799bc6d809'], 'v', false),
      ('public.buildpulse_social_add_member(uuid,text,text)', array['24d19511ec05f44adebfcb3f85790de9'], 'v', false),
      ('public.buildpulse_list_own_sessions()', array['8ce8fe1f5f2744c5a6e71e5f1fae0e2c'], 's', false)
    ) reviewed(signature, accepted_body_md5, volatility, security_definer)
    left join pg_proc p on p.oid=to_regprocedure(reviewed.signature)
    where p.oid is null
      or p.proowner <> 'postgres'::regrole
      or p.prosecdef is distinct from reviewed.security_definer
      or p.provolatile::text <> reviewed.volatility
      or not (md5(p.prosrc) = any(reviewed.accepted_body_md5))
      or not exists (
        select 1 from unnest(p.proconfig) as configuration(value)
        where configuration.value in ('search_path=', 'search_path=""')
      )
  ) then
    raise exception 'reviewed_function_definition_drift';
  end if;
end
$preflight$;

create or replace function private.buildpulse_social_create_conversation_impl(p_kind text,p_title text,p_member_handles text[] default '{}')
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=(select auth.uid()); cid uuid; h text; target uuid; allow_mode text; is_follower boolean; member_count int:=coalesce(cardinality(p_member_handles),0); recent_count int;
begin
 if uid is null then raise exception 'auth_required'; end if;
 if p_kind is null or p_kind not in ('direct','group','channel') then raise exception 'invalid_kind'; end if;
 if p_member_handles is null then p_member_handles:='{}'::text[]; end if;
 if coalesce(array_ndims(p_member_handles),1)<>1 then raise exception 'invalid_member_list' using errcode='22023'; end if;
 if member_count>50 then raise exception 'too_many_members'; end if;
 if p_kind='direct' and member_count<>1 then raise exception 'direct_requires_one_peer'; end if;
 if p_kind<>'direct' and (p_title is null or char_length(trim(p_title))<2 or char_length(trim(p_title))>120) then raise exception 'title_required'; end if;
 select count(*) into recent_count from public.buildpulse_social_conversations where created_by=uid and created_at>=now()-interval '10 minutes';
 if recent_count>=10 then raise exception 'conversation_rate_limited'; end if;
 insert into public.buildpulse_social_conversations(kind,title,created_by) values(p_kind,case when p_kind='direct' then null else trim(p_title) end,uid) returning id into cid;
 insert into public.buildpulse_social_members(conversation_id,user_id,role) values(cid,uid,'owner');
 foreach h in array p_member_handles loop
  select user_id,allow_messages into target,allow_mode from public.buildpulse_social_profiles where lower(handle)=lower(trim(h)) and discoverable=true;
  if target is null or target=uid then raise exception 'invalid_member'; end if;
  if p_kind='direct' then
   if allow_mode='nobody' then raise exception 'messages_not_allowed'; end if;
   if allow_mode='followers' then select exists(select 1 from public.buildpulse_social_follows where follower_id=uid and following_id=target) into is_follower; if not is_follower then raise exception 'messages_followers_only'; end if;
  end if;
  insert into public.buildpulse_social_members(conversation_id,user_id,role) values(cid,target,'member') on conflict do nothing;
 end loop;
 return cid;
end $$;
revoke all on function private.buildpulse_social_create_conversation_impl(text,text,text[]) from public,anon;
grant execute on function private.buildpulse_social_create_conversation_impl(text,text,text[]) to authenticated;

revoke all on function private.buildpulse_social_member_role(uuid) from public, anon;
revoke all on function private.buildpulse_social_add_member_impl(uuid,text,text) from public, anon;
revoke all on function private.buildpulse_list_own_sessions_impl() from public, anon;
grant execute on function private.buildpulse_social_member_role(uuid) to authenticated;
grant execute on function private.buildpulse_social_add_member_impl(uuid,text,text) to authenticated;
grant execute on function private.buildpulse_list_own_sessions_impl() to authenticated;
do $verify_acl$
begin
  if exists (
    select 1 from unnest(array[
      'private.buildpulse_social_member_role(uuid)',
      'private.buildpulse_social_create_conversation_impl(text,text,text[])',
      'private.buildpulse_social_add_member_impl(uuid,text,text)',
      'private.buildpulse_list_own_sessions_impl()',
      'public.buildpulse_social_create_conversation(text,text,text[])',
      'public.buildpulse_social_add_member(uuid,text,text)',
      'public.buildpulse_list_own_sessions()'
    ]) as expected(signature)
    where not has_function_privilege('authenticated', expected.signature, 'EXECUTE')
       or has_function_privilege('anon', expected.signature, 'EXECUTE')
  ) then
    raise exception 'reviewed_function_execution_boundary_invalid';
  end if;
end
$verify_acl$;
commit;
