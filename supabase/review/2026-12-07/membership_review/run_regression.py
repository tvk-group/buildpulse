#!/usr/bin/env python3
"""Run exact-source permission/RLS regression cases in a disposable local database.

Requires psql and an EMPTY database named tvk_test_*. Does not contact Supabase.
The harness deliberately replays revoked permissions and validates failure before
installing the draft repair. Source fixtures omit unrelated application tables.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PARSER = argparse.ArgumentParser(description=__doc__)
PARSER.add_argument('--host', required=True)
PARSER.add_argument('--port', default='5432')
PARSER.add_argument('--user', default='postgres')
PARSER.add_argument('--database', default='tvk_test_membership')
PARSER.add_argument('--psql', default='psql')
PARSER.add_argument('--allow-local-fixtures', action='store_true',
                    help='Explicit consent to write synthetic fixtures in the specified disposable local database')
ARGS = PARSER.parse_args()
if not ARGS.allow_local_fixtures:
    PARSER.error('--allow-local-fixtures is required to create synthetic test objects and rows')
local_socket = (ARGS.host.startswith('/') and ',' not in ARGS.host
                and Path(ARGS.host).is_dir())
if not (local_socket or ARGS.host in ('127.0.0.1', '::1')):
    raise SystemExit('Refusing non-local PostgreSQL host')
if re.fullmatch(r'tvk_test_[a-z0-9_]+', ARGS.database) is None:
    raise SystemExit('Refusing database without tvk_test_ prefix')
if re.fullmatch(r'[0-9]+', ARGS.port) is None or not 1 <= int(ARGS.port) <= 65535:
    raise SystemExit('Refusing invalid PostgreSQL port')
if ARGS.user != 'postgres':
    raise SystemExit('Fixture function owner must be postgres, not a browser role or arbitrary owner')
COMMAND = [ARGS.psql, '-X', '-w', '-v', 'ON_ERROR_STOP=1', '-Atq', '-h', ARGS.host,
           '-p', ARGS.port, '-U', ARGS.user, '-d', ARGS.database]
ENVIRONMENT = {key: value for key, value in os.environ.items() if not key.startswith('PG')}
ENVIRONMENT.update({'PGCONNECT_TIMEOUT': '5', 'PGAPPNAME': 'tvk_membership_fixture',
                    'PGPASSFILE': os.devnull, 'PGSERVICEFILE': os.devnull})
RESULTS: list[dict] = []

def psql(sql: str) -> subprocess.CompletedProcess:
    preamble = "\\set VERBOSITY verbose\nset statement_timeout='20s'; set lock_timeout='5s';\n"
    return subprocess.run(COMMAND, input=preamble+sql,
                          text=True, capture_output=True, timeout=30, env=ENVIRONMENT)

def setup(path: str) -> None:
    r = psql((ROOT/path).read_text())
    if r.returncode:
        raise RuntimeError(f'{path}: {r.stderr}')

def user_id(n: int) -> str:
    return f'00000000-0000-0000-0000-{n:012d}'

def transaction(sql: str, actor: int | None = 1, role: str = 'authenticated') -> str:
    claims = {'role': role}
    if actor is not None:
        claims['sub'] = user_id(actor)
    claims['session_id'] = '20000000-0000-0000-0000-000000000001'
    value = json.dumps(claims, separators=(',', ':'))
    check_role = f"""do $role_check$ begin
      if current_user <> '{role}' then raise exception 'effective_browser_role_mismatch'; end if;
      if exists (select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)) then
        raise exception 'browser_role_bypasses_rls';
      end if;
      if not row_security_active('public.buildpulse_social_conversations')
         or not row_security_active('public.buildpulse_social_members')
         or not row_security_active('public.buildpulse_social_messages') then
        raise exception 'fixture_row_security_inactive';
      end if;
    end $role_check$;"""
    return f"begin; set local role {role}; set local request.jwt.claims = '{value}';\n{check_role}\n{sql}\nrollback;"

def matches_expected_error(returncode, stderr, expected):
    if returncode == 0:
        return False
    errors = re.findall(r'^ERROR:\s+([0-9A-Z]{5}):\s+([^\r\n]*)$', stderr, re.MULTILINE)
    if len(errors) != 1:
        return False
    state, message = errors[0]
    if re.fullmatch(r'[0-9A-Z]{5}', expected):
        return state == expected
    return state == ('22023' if expected == 'invalid_member_list' else 'P0001') and message == expected

def case(name: str, sql: str, *, actor: int | None = 1, role: str = 'authenticated',
         expected: str | None = None, error: str | None = None) -> None:
    r = psql(transaction(sql, actor, role))
    if error is not None:
        passed = matches_expected_error(r.returncode, r.stderr, error)
    else:
        passed = r.returncode == 0 and (expected is None or r.stdout.strip() == expected)
    result = {'case': name, 'passed': passed, 'returncode': r.returncode,
              'stdout': r.stdout.strip(), 'stderr': r.stderr.strip()}
    RESULTS.append(result)
    print(('PASS' if passed else 'FAIL')+': '+name, flush=True)

# Verify the historical Phase 9 source before any fixture write.
phase9_path = ROOT / 'sources/20261027174500_require_governed_social_membership_rpc.sql'
phase9_bytes = phase9_path.read_bytes()
phase9_blob = hashlib.sha1(b'blob ' + str(len(phase9_bytes)).encode('ascii') + b'\0' + phase9_bytes).hexdigest()
if phase9_blob != '725f05dd41218c74a35a856d5536dc6a7e0e9124':
    raise SystemExit('Historical membership migration blob differs')

setup('fixture.sql')
setup('sources/090_buildpulse_social_core.sql')
setup('sources/130_social_private_authorization_boundary.sql')
setup('sources/131_private_session_inventory_boundary.sql')
setup('fixture-seed.sql')
# Prove the historical REVOKE changes the ACL, rather than only replaying it
# after the fixture seed already revoked INSERT. Temporary grants and the
# historical revoke are atomic; a failed assertion cannot leave grants behind.
phase9_transition = psql("""begin;
grant insert on public.buildpulse_social_members to anon, authenticated;
do $before$ begin
  if not has_table_privilege('anon','public.buildpulse_social_members','INSERT')
     or not has_table_privilege('authenticated','public.buildpulse_social_members','INSERT') then
    raise exception 'phase9_fixture_insert_grants_missing';
  end if;
end $before$;
""" + phase9_bytes.decode('utf-8') + """
do $after$ begin
  if has_table_privilege('anon','public.buildpulse_social_members','INSERT')
     or has_table_privilege('authenticated','public.buildpulse_social_members','INSERT') then
    raise exception 'phase9_fixture_insert_grants_not_revoked';
  end if;
end $after$;
commit;""")
if phase9_transition.returncode != 0:
    raise RuntimeError(f'Phase 9 isolated ACL transition failed: {phase9_transition.stderr}')

# The main source grants helper execution; demonstrate its intended operation.
case('baseline invoker wrapper calls private definer',
     "select public.buildpulse_social_create_conversation('group','Fixture valid','{}'::text[]) is not null;", expected='t')
case('baseline membership RLS returns only own conversations',
     'select count(*) from public.buildpulse_social_conversations;', expected='2')
case('baseline 2D array creates direct conversation with two peers (defect)',
     """do $$ declare c uuid; n int; begin
       c:=public.buildpulse_social_create_conversation('direct',null,array[['target_e','target_f']]);
       select count(*) into n from public.buildpulse_social_members where conversation_id=c;
       if n<>3 then raise exception 'expected reproduced 3-member direct conversation, got %',n; end if;
     end $$;""")

# Reproduce the historical revoked-ACL configuration; these failures are expected.
setup('sources/130_revoke_direct_private_helper_execution.sql')
case('revoked helper breaks create wrapper with 42501',
     "select public.buildpulse_social_create_conversation('group','Fixture valid','{}'::text[]);", error='42501')
case('revoked helper breaks add-member wrapper with 42501',
     "select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','target_e','member');", error='42501')
case('revoked helper breaks ciphertext RLS with 42501',
     'select count(*) from public.buildpulse_social_messages;', error='42501')
case('revoked helper breaks session inventory wrapper with 42501',
     'select count(*) from public.buildpulse_list_own_sessions();', error='42501')

setup('20261207090000_restore_social_helper_execution_draft.sql')

# Intended RPC paths function without granting direct conversation/member writes.
case('repaired create wrapper succeeds',
     "select public.buildpulse_social_create_conversation('group','Fixture valid','{}'::text[]) is not null;", expected='t')
case('null handle list means empty group',
     "select public.buildpulse_social_create_conversation('group','Fixture null',null::text[]) is not null;", expected='t')
case('public wrappers remain invoker',
     """select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.proname in ('buildpulse_social_create_conversation','buildpulse_social_add_member','buildpulse_list_own_sessions') and p.prosecdef;""", expected='0')
case('direct conversation insert remains denied',
     "insert into public.buildpulse_social_conversations(kind,title,created_by) values ('group','Bypass',auth.uid());", error='42501')
case('direct membership insert remains denied',
     """do $acl$ begin
       if has_table_privilege('authenticated','public.buildpulse_social_members','INSERT')
          or has_table_privilege('anon','public.buildpulse_social_members','INSERT') then
         raise exception 'historical_membership_insert_acl_not_revoked';
       end if;
     end $acl$;
     insert into public.buildpulse_social_members(conversation_id,user_id,role)
       values ('10000000-0000-0000-0000-000000000003',auth.uid(),'owner');""", error='42501')

# Both the wrapper and implementation enforce actor authorization.
case('owner can invite a member',
     """select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','target_e','member');
        select role from public.buildpulse_social_members where conversation_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000005';""", expected='member')
case('owner can invite a moderator',
     """select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','target_e','moderator');
        select role from public.buildpulse_social_members where conversation_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000005';""", expected='moderator')
case('moderator can invite a member',
     """select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','target_e','member');
        select role from public.buildpulse_social_members where conversation_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000005';""", actor=2, expected='member')
case('moderator cannot invite a moderator',
     "select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','target_e','moderator');", actor=2, error='owner_required_for_moderator')
case('member cannot invite through wrapper',
     "select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','target_e','member');", actor=3, error='not_allowed')
case('nonmember cannot call private helper to invite',
     "select private.buildpulse_social_add_member_impl('10000000-0000-0000-0000-000000000001','target_e','member');", actor=4, error='not_allowed')
case('private helper rejects actorless JWT',
     "select private.buildpulse_social_create_conversation_impl('group','No actor','{}'::text[]);", actor=None, error='auth_required')
case('owner role cannot be inserted through private helper',
     "select private.buildpulse_social_add_member_impl('10000000-0000-0000-0000-000000000001','target_e','owner');", error='invalid_role')
case('direct conversation cannot gain members through helper',
     "select private.buildpulse_social_add_member_impl('10000000-0000-0000-0000-000000000002','target_e','member');", error='not_allowed')
case('existing owner cannot be downgraded by conflict',
     """select public.buildpulse_social_add_member('10000000-0000-0000-0000-000000000001','owner_a','member');
        select role from public.buildpulse_social_members where conversation_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000001';""",
     actor=2, expected='owner')
case('anonymous cannot invoke public wrapper',
     "select public.buildpulse_social_create_conversation('group','Anon','{}'::text[]);", actor=None, role='anon', error='42501')
case('anonymous cannot invoke private helper',
     "select private.buildpulse_social_member_role('10000000-0000-0000-0000-000000000001');", actor=None, role='anon', error='42501')

# Reads must be tenant-scoped even though private helpers bypass RLS.
case('owner sees two own conversations',
     'select count(*) from public.buildpulse_social_conversations;', expected='2')
case('unrelated user sees no conversations',
     'select count(*) from public.buildpulse_social_conversations;', actor=6, expected='0')
case('membership lookup reveals only caller role',
     "select private.buildpulse_social_member_role('10000000-0000-0000-0000-000000000001') is null;", actor=4, expected='t')
case('member sees own group ciphertext only',
     'select string_agg(ciphertext,\',\') from public.buildpulse_social_messages;', actor=3, expected='fixture_ciphertext_a')
case('unrelated user sees no ciphertext',
     'select count(*) from public.buildpulse_social_messages;', actor=6, expected='0')
case('session wrapper returns actor own session only',
     "select string_agg(user_agent,',') from public.buildpulse_list_own_sessions();", expected='fixture_a')
case('direct session helper returns actor own session only',
     "select string_agg(user_agent,',') from private.buildpulse_list_own_sessions_impl();", actor=2, expected='fixture_b')
case('actorless session helper returns no sessions',
     'select count(*) from private.buildpulse_list_own_sessions_impl();', actor=None, expected='0')

# Input and direct-message permission checks apply at the SQL boundary.
case('multidimensional direct handles rejected',
     "select public.buildpulse_social_create_conversation('direct',null,array[['target_e','target_f']]);", error='invalid_member_list')
case('more than 50 handles rejected',
     "select public.buildpulse_social_create_conversation('group','Too many',array_fill('target_e'::text,array[51]));", error='too_many_members')
case('direct requires exactly one peer',
     "select public.buildpulse_social_create_conversation('direct',null,array['target_e','target_f']);", error='direct_requires_one_peer')
case('null kind rejected explicitly',
     "select public.buildpulse_social_create_conversation(null,'Invalid','{}'::text[]);", error='invalid_kind')
case('direct recipient nobody respected',
     "select private.buildpulse_social_create_conversation_impl('direct',null,array['quiet_g']);", error='messages_not_allowed')
case('direct recipient followers respected',
     "select private.buildpulse_social_create_conversation_impl('direct',null,array['follow_h']);", error='messages_followers_only')
case('nonmember cannot insert ciphertext',
     "insert into public.buildpulse_social_messages(conversation_id,sender_id,ciphertext,nonce,client_message_id) values ('10000000-0000-0000-0000-000000000001',auth.uid(),'fixture_ciphertext','fixture_nonce','nonmember_message');",
     actor=6, error='42501')
case('member cannot impersonate sender',
     "insert into public.buildpulse_social_messages(conversation_id,sender_id,ciphertext,nonce,client_message_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','fixture_ciphertext','fixture_nonce','spoofed_message');", error='42501')
case('member can insert own ciphertext',
     "insert into public.buildpulse_social_messages(conversation_id,sender_id,ciphertext,nonce,client_message_id) values ('10000000-0000-0000-0000-000000000001',auth.uid(),'fixture_ciphertext','fixture_nonce','valid_message') returning client_message_id;", expected='valid_message')

# Verify grant repair is idempotent against the same application source.
setup('20261207090000_restore_social_helper_execution_draft.sql')
case('repair replay remains operational',
     "select public.buildpulse_social_create_conversation('group','Replay','{}'::text[]) is not null;", expected='t')
output = {'environment': 'isolated local PostgreSQL, synthetic fixtures',
          'production_tested': False, 'passed': sum(x['passed'] for x in RESULTS),
          'total': len(RESULTS), 'results': RESULTS}
(ROOT/'regression-results.json').write_text(json.dumps(output, indent=2)+'\n')
print(json.dumps({'passed': output['passed'], 'total': output['total']}))
raise SystemExit(0 if all(x['passed'] for x in RESULTS) else 1)
