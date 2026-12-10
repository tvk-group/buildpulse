#!/usr/bin/env python3
"""Record exact Phase 9 review coverage, never production acceptance."""
import json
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

def review(root):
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
    if len(sys.argv) != 1:
        raise SystemExit("No arbitrary harness path permitted")
    receipt = review(Path(__file__).resolve().parents[1])
    print(json.dumps(receipt, sort_keys=True))
    raise SystemExit(0 if receipt["review_suite_passed"] else 1)
