#!/usr/bin/env python3
"""Run source-derived database regressions only against a disposable local DB."""
import json
import os
from pathlib import Path
import re
import threading
import time
import unittest

try:
    import psycopg as pg
    from psycopg.conninfo import conninfo_to_dict as parse_conninfo
except ImportError:
    import psycopg2 as pg
    from psycopg2.extensions import parse_dsn as parse_conninfo

ROOT = Path(__file__).resolve().parent
DSN = os.environ.get("PHASE9_TEST_DSN", "")
USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
CONVERSATION = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
APP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
APP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"


def connect():
    if not DSN:
        raise RuntimeError("Set PHASE9_TEST_DSN to the disposable local phase9_regression database")
    if os.environ.get("PHASE9_ALLOW_RESET") != "local-fixtures-only":
        raise RuntimeError("Set PHASE9_ALLOW_RESET=local-fixtures-only to authorize resetting this dedicated local fixture database")
    parameters = parse_conninfo(DSN)
    host = parameters.get("host", "")
    database = parameters.get("dbname", "")
    # Resolve only an explicitly selected local socket or loopback literal.
    # Never discover a server, use a connection-service profile, or use a tunnel.
    local_socket = host.startswith("/") and "," not in host and Path(host).is_dir()
    if not local_socket and host not in {"127.0.0.1", "::1"}:
        raise RuntimeError("An explicit local socket directory or loopback address is required")
    if parameters.get("service") or parameters.get("hostaddr"):
        raise RuntimeError("Connection-service profiles and hostaddr overrides are not allowed")
    if not re.fullmatch(r"phase9_regression(?:_[a-z0-9]+)?",database):
        raise RuntimeError("An explicit disposable phase9_regression database name is required")
    if not parameters.get("user"):
        raise RuntimeError("An explicit local fixture owner is required")
    parameters.update(service="", hostaddr="", passfile=os.devnull,
                      password=parameters.get("password", ""), connect_timeout=5,
                      options="-c statement_timeout=15000 -c lock_timeout=10000")
    conn = pg.connect(**parameters)
    with conn.cursor() as cur:
        cur.execute("SELECT current_database(), inet_server_addr()::text, current_user")
        name, address, owner = cur.fetchone()
    conn.rollback()
    if name != database or address not in (None, "127.0.0.1", "::1") or owner in {"authenticated","anon","service_role"}:
        conn.close()
        raise RuntimeError("Refusing fixture writes outside a local phase9_regression database")
    return conn


def execute(conn, sql, params=None):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall() if cur.description else None


def source(name):
    return (ROOT / "source" / name).read_text()


def browser(conn, user=USER_A, isolation="READ COMMITTED", jwt_role="authenticated"):
    if isolation not in {"READ COMMITTED","READ UNCOMMITTED","REPEATABLE READ","SERIALIZABLE"}:
        raise ValueError("Unsupported isolation level")
    execute(conn, "BEGIN ISOLATION LEVEL " + isolation)
    execute(conn, "SET LOCAL statement_timeout='15s'")
    execute(conn, "SET LOCAL lock_timeout='10s'")
    execute(conn, "SET LOCAL ROLE authenticated")
    state = execute(conn, """SELECT current_user,rolsuper,rolbypassrls,
      row_security_active('public.buildpulse_account_deletion_requests'),
      row_security_active('public.buildpulse_social_messages'),
      row_security_active('public.purchases')
      FROM pg_roles WHERE rolname=current_user""")[0]
    if state != ("authenticated",False,False,True,True,True):
        raise RuntimeError("Browser fixture is not running as authenticated with active RLS")
    claims = {"sub": user}
    if jwt_role is not None:
        claims["role"] = jwt_role
    execute(conn, "SELECT set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    return conn


MESSAGE_SQL = """INSERT INTO public.buildpulse_social_messages
 (conversation_id,sender_id,ciphertext,nonce,client_message_id,key_version,created_at)
 VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id,created_at"""


def message(conn, key="message-00001", user=USER_A, ciphertext="ciphertext-example", nonce="nonce-example", version=1, created="2000-01-01T00:00:00Z"):
    return execute(conn, MESSAGE_SQL, (CONVERSATION, user, ciphertext, nonce, key, version, created))


def sqlstate(error):
    return getattr(error, "sqlstate", None) or getattr(error, "pgcode", None)


def fixture():
    conn = connect()
    conn.autocommit = True
    # Fail before destructive schema setup if a pre-existing browser role could
    # bypass RLS. Never alter existing shared-cluster roles to make tests pass.
    existing_roles = execute(conn,"SELECT rolname,rolsuper,rolbypassrls,pg_has_role(oid,current_user,'USAGE') FROM pg_roles WHERE rolname IN ('authenticated','anon')")
    if any(superuser or bypass or inherits_owner for _,superuser,bypass,inherits_owner in existing_roles):
        conn.close()
        raise RuntimeError("Existing browser roles must not bypass RLS or inherit the fixture owner")
    execute(conn, """
      DROP SCHEMA IF EXISTS private CASCADE;
      DROP SCHEMA IF EXISTS auth CASCADE;
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
      CREATE SCHEMA auth;
      CREATE SCHEMA private;
      DO $$ BEGIN
        IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF;
        IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF;
        IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
      END $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
      $$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(auth.jwt()->>'sub','')::uuid
      $$;
      GRANT USAGE ON SCHEMA public,auth,private TO authenticated,anon,service_role;
    """)
    execute(conn, "INSERT INTO auth.users VALUES (%s),(%s)", (USER_A, USER_B))
    for name in [
        "supabase/migrations/090_buildpulse_social_core.sql",
        "supabase/migrations/092_buildpulse_crypto_agility.sql",
        "supabase/migrations/130_account_deletion_requests.sql",
        "supabase/migrations/20261027170300_enforce_deletion_cooling_off.sql",
        "supabase/migrations/20261027175500_message_ingestion_admission_limits.sql",
    ]:
        execute(conn, source(name))
    execute(conn, """
      GRANT SELECT,INSERT,UPDATE ON public.buildpulse_account_deletion_requests TO authenticated;
      GRANT SELECT,INSERT ON public.buildpulse_social_messages TO authenticated;
      ALTER TABLE public.buildpulse_social_messages ENABLE ROW LEVEL SECURITY;
      CREATE POLICY message_fixture_select ON public.buildpulse_social_messages FOR SELECT TO authenticated USING(sender_id=auth.uid());
      CREATE POLICY message_fixture_insert ON public.buildpulse_social_messages FOR INSERT TO authenticated WITH CHECK(sender_id=auth.uid());
      CREATE TABLE public.investor_applications(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),round_key text NOT NULL);
      CREATE TABLE public.purchases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id),round_key text NOT NULL,application_id uuid REFERENCES public.investor_applications(id),status text NOT NULL DEFAULT 'pending',confirmed_at timestamptz,token_amount numeric);
      ALTER TABLE public.investor_applications ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
      CREATE POLICY applications_own_read ON public.investor_applications FOR SELECT TO authenticated USING(user_id=auth.uid());
      CREATE POLICY purchases_own_read ON public.purchases FOR SELECT TO authenticated USING(user_id=auth.uid());
      CREATE POLICY purchases_insert_own_pending ON public.purchases FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid());
      GRANT SELECT ON public.investor_applications TO authenticated;
      GRANT SELECT,INSERT ON public.purchases TO authenticated;
    """)
    execute(conn, source("enm_purchase_application_owner.sql"))
    execute(conn, "INSERT INTO public.buildpulse_social_conversations(id,created_by) VALUES (%s,%s)", (CONVERSATION, USER_A))
    execute(conn, "INSERT INTO public.investor_applications VALUES (%s,%s,'round-a'),(%s,%s,'round-a')", (APP_A,USER_A,APP_B,USER_B))
    version = execute(conn, "SELECT version()")[0][0]
    conn.close()
    return version


class Phase9Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        print("PostgreSQL:", fixture())

    def setUp(self):
        self.admin = connect()
        self.admin.autocommit = True
        execute(self.admin, "TRUNCATE public.buildpulse_account_deletion_requests,public.buildpulse_social_messages,public.purchases")
        execute(self.admin, source("supabase/migrations/20261027175500_message_ingestion_admission_limits.sql"))
        self.db = connect()
        browser(self.db)

    def tearDown(self):
        self.db.rollback()
        self.db.close()
        self.admin.close()

    def denied(self, conn, sql, params=None, state="42501"):
        execute(conn, "SAVEPOINT denied")
        try:
            with self.assertRaises(pg.Error) as failure:
                execute(conn, sql, params)
            self.assertEqual(sqlstate(failure.exception), state)
        finally:
            execute(conn, "ROLLBACK TO SAVEPOINT denied")

    def seed_messages(self, count):
        execute(self.admin, """INSERT INTO public.buildpulse_social_messages
          (conversation_id,sender_id,ciphertext,nonce,client_message_id)
          SELECT %s,%s,'ciphertext-example','nonce-example','seed-message-'||g FROM generate_series(1,%s) g""", (CONVERSATION,USER_A,count))

    def deletion_insert(self, user=USER_A):
        return execute(self.db, """INSERT INTO public.buildpulse_account_deletion_requests
          (user_id,status,requested_at,eligible_at,cancelled_at,completed_at,last_error)
          VALUES (%s,'pending','2000-01-01','2000-01-02','2000-01-03','2000-01-04','forged')
          RETURNING id,requested_at,eligible_at,cancelled_at,completed_at,last_error""", (user,))[0]

    def test_deletion_insert_stamps_full_seven_day_window(self):
        row = self.deletion_insert()
        self.assertEqual((row[2]-row[1]).total_seconds(), 7*86400)
        self.assertGreater(row[1].year, 2020)
        self.assertEqual(row[3:], (None,None,None))

    def test_deletion_cancel_preserves_original_window_and_clears_forged_completion(self):
        row = self.deletion_insert()
        result = execute(self.db, """UPDATE public.buildpulse_account_deletion_requests
          SET status='cancelled',requested_at='2000-01-01',eligible_at='2000-01-02',completed_at='2000-01-03',last_error='forged'
          RETURNING requested_at,eligible_at,cancelled_at,completed_at,last_error""")[0]
        self.assertEqual(result[:2],row[1:3])
        self.assertIsNotNone(result[2])
        self.assertEqual(result[3:],(None,None))

    def test_deletion_cancel_restart_resets_cooling_period(self):
        row = self.deletion_insert()
        execute(self.db, "UPDATE public.buildpulse_account_deletion_requests SET status='cancelled'")
        result=execute(self.db, "UPDATE public.buildpulse_account_deletion_requests SET status='pending',eligible_at='2000-01-01' RETURNING requested_at,eligible_at,cancelled_at,completed_at,last_error")[0]
        self.assertGreaterEqual(result[0],row[1])
        self.assertEqual((result[1]-result[0]).total_seconds(),7*86400)
        self.assertEqual(result[2:],(None,None,None))

    def test_deletion_failed_restart_allowed(self):
        execute(self.admin, "INSERT INTO public.buildpulse_account_deletion_requests(user_id,status,requested_at,eligible_at,last_error) VALUES (%s,'failed','2000-01-01','2000-01-02','worker-error')",(USER_A,))
        row=execute(self.db,"UPDATE public.buildpulse_account_deletion_requests SET status='pending' RETURNING requested_at,eligible_at,last_error")[0]
        self.assertGreater(row[0].year,2020)
        self.assertEqual((row[1]-row[0]).total_seconds(),7*86400)
        self.assertIsNone(row[2])

    def test_deletion_identity_and_forbidden_status_rejected(self):
        self.deletion_insert()
        for sql in [
            "UPDATE public.buildpulse_account_deletion_requests SET status='cancelled',id=gen_random_uuid()",
            "UPDATE public.buildpulse_account_deletion_requests SET status='cancelled',user_id='"+USER_B+"'",
            "UPDATE public.buildpulse_account_deletion_requests SET status='pending',eligible_at='2000-01-01'",
            "UPDATE public.buildpulse_account_deletion_requests SET status='completed'",
            "UPDATE public.buildpulse_account_deletion_requests SET status='processing'",
        ]:
            self.denied(self.db,sql)

    def test_deletion_other_user_insert_denied(self):
        self.denied(self.db,"INSERT INTO public.buildpulse_account_deletion_requests(user_id) VALUES (%s)",(USER_B,))

    def test_deletion_other_user_hidden_and_unchanged(self):
        execute(self.admin,"INSERT INTO public.buildpulse_account_deletion_requests(user_id) VALUES (%s)",(USER_B,))
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_account_deletion_requests")[0][0],0)
        self.assertEqual(execute(self.db,"UPDATE public.buildpulse_account_deletion_requests SET status='cancelled' RETURNING id"),[])

    def test_deletion_processing_and_completed_update_zero_rows(self):
        for status in ["processing","completed"]:
            execute(self.admin,"DELETE FROM public.buildpulse_account_deletion_requests")
            execute(self.admin,"INSERT INTO public.buildpulse_account_deletion_requests(user_id,status) VALUES (%s,%s)",(USER_A,status))
            self.assertEqual(execute(self.db,"UPDATE public.buildpulse_account_deletion_requests SET status='cancelled' RETURNING id"),[])

    def test_deletion_trusted_worker_state_transition_remains_possible(self):
        execute(self.admin,"INSERT INTO public.buildpulse_account_deletion_requests(user_id,status,eligible_at) VALUES (%s,'pending','2000-01-01')",(USER_A,))
        execute(self.admin,"UPDATE public.buildpulse_account_deletion_requests SET status='processing'")
        execute(self.admin,"UPDATE public.buildpulse_account_deletion_requests SET status='completed',completed_at=clock_timestamp()")
        self.assertEqual(execute(self.admin,"SELECT status FROM public.buildpulse_account_deletion_requests")[0][0],"completed")

    def test_message_payload_boundaries(self):
        for field,value in [("ciphertext","short"),("ciphertext","x"*100001),("nonce","short"),("nonce","x"*1001),("key","short"),("key","x"*201),("version",0),("version",100001)]:
            args={"ciphertext":"ciphertext-example","nonce":"nonce-example","key":"valid-message-001","version":1}
            args[field]=value
            execute(self.db,"SAVEPOINT payload")
            with self.assertRaises(pg.Error) as failure:
                message(self.db,**args)
            self.assertEqual(sqlstate(failure.exception),"22023")
            execute(self.db,"ROLLBACK TO SAVEPOINT payload")
        self.assertEqual(len(message(self.db,key="valid-message-001",ciphertext="x"*8,nonce="x"*8)),1)
        self.assertEqual(len(message(self.db,key="valid-message-002",ciphertext="x"*100000,nonce="x"*1000,version=100000)),1)

    def test_message_sender_spoof_denied(self):
        self.denied(self.db,MESSAGE_SQL,(CONVERSATION,USER_B,"ciphertext-example","nonce-example","valid-message-001",1,"2000-01-01"))

    def test_message_created_at_is_server_received_time(self):
        result=message(self.db)
        self.assertGreater(result[0][1].year,2020)

    def test_message_thirtieth_allowed_thirty_first_denied(self):
        self.seed_messages(29)
        message(self.db)
        execute(self.db,"SAVEPOINT limit_test")
        with self.assertRaises(pg.Error) as failure:
            message(self.db,key="message-00002")
        self.assertEqual(sqlstate(failure.exception),"P0001")
        self.assertIn("message_rate_limited",str(failure.exception))
        execute(self.db,"ROLLBACK TO SAVEPOINT limit_test")
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],30)

    def test_message_bulk_insert_respects_limit_and_rolls_back_whole_statement(self):
        self.seed_messages(29)
        self.denied(self.db,"""INSERT INTO public.buildpulse_social_messages(conversation_id,sender_id,ciphertext,nonce,client_message_id)
          SELECT %s,%s,'ciphertext-example','nonce-example','bulk-message-'||g FROM generate_series(1,2) g""",(CONVERSATION,USER_A),state="P0001")
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],29)

    def test_message_count_ignores_aged_rows(self):
        self.seed_messages(30)
        execute(self.admin,"UPDATE public.buildpulse_social_messages SET created_at=clock_timestamp()-interval '2 minutes'")
        message(self.db)
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],31)

    def test_message_read_committed_sees_concurrent_commit_after_snapshot(self):
        self.seed_messages(29)
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],29)
        other=connect()
        try:
            browser(other)
            message(other,key="concurrent-message")
            other.commit()
            self.denied(self.db,MESSAGE_SQL,(CONVERSATION,USER_A,"ciphertext-example","nonce-example","after-concurrent-message",1,"2000-01-01"),state="P0001")
        finally:
            other.close()

    def test_message_original_repeatable_read_reproduces_limit_bypass(self):
        self.db.rollback()
        self.seed_messages(29)
        browser(self.db,isolation="REPEATABLE READ")
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],29)
        other=connect()
        try:
            browser(other)
            message(other,key="concurrent-message")
            other.commit()
            message(self.db,key="after-concurrent-message")
            self.db.commit()
            # This PASS proves a defect in the original guard, not a passing security property.
            self.assertEqual(execute(self.admin,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],31)
        finally:
            other.close()

    def test_message_proposed_guard_rejects_repeatable_read(self):
        execute(self.admin,(ROOT/'proposed'/'message_repeatable_read_guard.sql').read_text())
        self.db.rollback()
        browser(self.db,isolation="REPEATABLE READ")
        self.denied(self.db,MESSAGE_SQL,(CONVERSATION,USER_A,"ciphertext-example","nonce-example","rr-proposal-test",1,"2000-01-01"),state="25001")

    def test_message_proposed_guard_preserves_read_committed(self):
        execute(self.admin,(ROOT/'proposed'/'message_repeatable_read_guard.sql').read_text())
        message(self.db)
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],1)

    def test_message_proposed_guard_preserves_trusted_worker_path(self):
        execute(self.admin,(ROOT/'proposed'/'message_repeatable_read_guard.sql').read_text())
        trusted=connect()
        try:
            execute(trusted,"BEGIN ISOLATION LEVEL REPEATABLE READ")
            message(trusted,key="trusted-rr-message")
            trusted.commit()
            self.assertEqual(execute(self.admin,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],1)
        finally:
            trusted.close()

    def test_message_concurrent_read_committed_waiter_is_rejected(self):
        self.db.rollback()
        self.seed_messages(29)
        browser(self.db)
        message(self.db,key="holds-advisory-lock")
        results=[]
        started=threading.Event()
        def waiter():
            other=connect()
            try:
                browser(other)
                started.set()
                message(other,key="waiting-for-lock")
                other.commit()
                results.append("accepted")
            except pg.Error as error:
                other.rollback()
                results.append(sqlstate(error))
            finally:
                other.close()
        thread=threading.Thread(target=waiter)
        thread.start()
        self.assertTrue(started.wait(5))
        deadline=time.monotonic()+5
        waiting=False
        while time.monotonic()<deadline:
            waiting=execute(self.admin,"SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory')")[0][0]
            if waiting:
                break
            time.sleep(0.01)
        self.assertTrue(waiting,"Second sender must be blocked by the advisory lock")
        self.db.commit()
        thread.join(5)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results,["P0001"])
        self.assertEqual(execute(self.admin,"SELECT count(*) FROM public.buildpulse_social_messages")[0][0],30)

    def test_enm_own_same_round_and_optional_application_allowed(self):
        for application in [APP_A,None]:
            execute(self.db,"INSERT INTO public.purchases(user_id,round_key,application_id) VALUES (%s,'round-a',%s)",(USER_A,application))
        self.assertEqual(execute(self.db,"SELECT count(*) FROM public.purchases")[0][0],2)

    def test_enm_other_owner_application_and_wrong_round_rejected(self):
        self.denied(self.db,"INSERT INTO public.purchases(user_id,round_key,application_id) VALUES (%s,'round-a',%s)",(USER_A,APP_B))
        self.denied(self.db,"INSERT INTO public.purchases(user_id,round_key,application_id) VALUES (%s,'round-b',%s)",(USER_A,APP_A))
        self.denied(self.db,"INSERT INTO public.purchases(user_id,round_key,application_id) VALUES (%s,'round-a',%s)",(USER_B,APP_B))

    def test_enm_confirmed_or_allocated_purchase_rejected(self):
        for extra in ["status='confirmed'","confirmed_at=clock_timestamp()","token_amount=1"]:
            column,value=extra.split("=",1)
            self.denied(self.db,"INSERT INTO public.purchases(user_id,round_key,"+column+") VALUES (%s,'round-a',"+value+")",(USER_A,))

    def test_enm_nonexistent_application_rejected_by_policy(self):
        self.denied(self.db,"INSERT INTO public.purchases(user_id,round_key,application_id) VALUES (%s,'round-a',gen_random_uuid())",(USER_A,))


if __name__ == "__main__":
    unittest.main(verbosity=2)
