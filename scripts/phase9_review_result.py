#!/usr/bin/env python3
"""Record exact Phase 9 review coverage, never production acceptance."""
import json
import os
import re
import stat
from pathlib import Path
import runpy
import sys
import unittest

EXPECTED = (
    "test_deletion_insert_stamps_full_seven_day_window",
    "test_deletion_cancel_preserves_original_window_and_clears_forged_completion",
    "test_deletion_cancel_restart_resets_cooling_period",
    "test_deletion_failed_restart_allowed",
    "test_deletion_identity_and_forbidden_status_rejected",
    "test_deletion_other_user_insert_denied",
    "test_deletion_other_user_hidden_and_unchanged",
    "test_deletion_processing_and_completed_update_zero_rows",
    "test_deletion_trusted_worker_state_transition_remains_possible",
    "test_message_payload_boundaries",
    "test_message_sender_spoof_denied",
    "test_message_created_at_is_server_received_time",
    "test_message_thirtieth_allowed_thirty_first_denied",
    "test_message_bulk_insert_respects_limit_and_rolls_back_whole_statement",
    "test_message_count_ignores_aged_rows",
    "test_message_read_committed_sees_concurrent_commit_after_snapshot",
    "test_message_original_repeatable_read_reproduces_limit_bypass",
    "test_message_proposed_guard_rejects_repeatable_read",
    "test_message_proposed_guard_preserves_read_committed",
    "test_message_proposed_guard_preserves_trusted_worker_path",
    "test_message_concurrent_read_committed_waiter_is_rejected",
    "test_enm_own_same_round_and_optional_application_allowed",
    "test_enm_other_owner_application_and_wrong_round_rejected",
    "test_enm_confirmed_or_allocated_purchase_rejected",
    "test_enm_nonexistent_application_rejected_by_policy",
)
BASELINE = "test_message_original_repeatable_read_reproduces_limit_bypass"
PROPOSED = tuple(n for n in EXPECTED if n.startswith("test_message_proposed_guard_"))

def classify(expected, passed, failures, errors, skipped, unexpected, runs):
    expected = tuple(expected)
    exact = len(expected) == len(set(expected)) and len(passed) == len(set(passed)) and set(passed) == set(expected) and runs == len(expected)
    return bool(exact and not (failures or errors or skipped or unexpected))

class Result(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.passed = []
    def addSuccess(self, test):
        super().addSuccess(test)
        self.passed.append(test._testMethodName)

def check_dir(p, uid):
    s = p.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid != uid or s.st_mode & 0o077:
        raise ValueError("not private")

def expected_dsn(p):
    return f"host={p}/socket port=55433 dbname=phase9_regression_ci user=postgres"

def validate_identity(row, p):
    expected = ("phase9_regression_ci", None, "postgres", str(p/"data"), str(p/"socket"), "55433")
    if tuple(row) != expected:
        raise ValueError("unexpected fixture identity")

def admit_fixture(cluster):
    # The archived harness can reset schemas; independently verify the target
    # before importing it. No ambient libpq profile, TCP, or tunnel.
    if os.geteuid() == 0 or not re.fullmatch(r"/tmp/buildpulse-phase9\.[A-Za-z0-9]{8}", str(cluster)):
        raise ValueError("private non-root fixture cluster required")
    if any(k.startswith("PG") for k in os.environ):
        raise ValueError("ambient libpq environment prohibited")
    if os.environ.get("PHASE9_ALLOW_RESET") != "local-fixtures-only" or os.environ.get("PHASE9_TEST_DSN") != expected_dsn(cluster):
        raise ValueError("fixture consent or exact DSN missing")
    for path in (cluster, cluster/"data", cluster/"socket"):
        check_dir(path, os.geteuid())
    if (cluster/"data"/"PG_VERSION").read_text().strip() != "17":
        raise ValueError("PostgreSQL 17 fixture required")
    info = (cluster/"socket"/".s.PGSQL.55433").lstat()
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.geteuid():
        raise ValueError("private fixture socket required")
    import psycopg
    with psycopg.connect(expected_dsn(cluster), connect_timeout=5,
                         options="-c default_transaction_read_only=on",
                         autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT current_database()::text, inet_server_addr()::text, current_user::text, current_setting('data_directory'), current_setting('unix_socket_directories'), current_setting('port')")
            validate_identity(cur.fetchone(), cluster)

def review(root, cluster):
    admit_fixture(cluster)
    # Invoke only via run_phase9_isolated_pg17.sh, after source/fixture admission.
    path = root / "supabase/review/2026-12-07/phase9_behavior_review/test_phase9.py"
    module = runpy.run_path(str(path), run_name="phase9_review")
    cls = module["Phase9Tests"]
    loader = unittest.TestLoader()
    discovered = loader.getTestCaseNames(cls)
    if set(discovered) != set(EXPECTED) or len(discovered) != len(EXPECTED):
        raise RuntimeError("Phase 9 test inventory changed; independent review required")
    r = Result()
    loader.loadTestsFromTestCase(cls).run(r)
    passed = classify(EXPECTED,r.passed,r.failures,r.errors,r.skipped,r.unexpectedSuccesses,r.testsRun)
    return {
        "expected": len(EXPECTED), "executed": r.testsRun, "passed": len(r.passed),
        "failures": len(r.failures), "errors": len(r.errors), "skipped": len(r.skipped),
        "expected_failures": len(r.expectedFailures), "unexpected_successes": len(r.unexpectedSuccesses),
        "missing_passes": sorted(set(EXPECTED)-set(r.passed)),
        "baseline_defect_reproduced": BASELINE in r.passed,
        "proposed_guard_cases_passed": sum(n in r.passed for n in PROPOSED),
        "proposed_guard_cases_expected": len(PROPOSED),
        "review_suite_passed": passed, "production_apply_authorized": False,
    }

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Explicit private fixture cluster required; use isolated runner")
    receipt = review(Path(__file__).resolve().parents[1], Path(sys.argv[1]))
    print(json.dumps(receipt, sort_keys=True))
    raise SystemExit(0 if receipt["review_suite_passed"] else 1)
