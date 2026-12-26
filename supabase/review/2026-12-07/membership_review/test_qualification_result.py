"""Synthetic classifier tests; native PostgreSQL remains a separate gate."""
import unittest
from qualification_result import classify_result, TARGET_BEGIN as B, TARGET_END as E

DENIED = 'ERROR:  42501:  permission denied for table fixture\n'
APP = 'ERROR:  P0001:  not_allowed\n'

class ResultTests(unittest.TestCase):
    def test_preflight_failure_rejected(self):
        self.assertFalse(classify_result(3, '', DENIED, error='42501')[0])

    def test_preflight_output_rejected(self):
        self.assertFalse(classify_result(3, 'unexpected\n'+B, DENIED, error='42501')[0])

    def test_target_permission_failure(self):
        self.assertTrue(classify_result(3, B+'\n', DENIED, error='42501')[0])

    def test_target_application_failure(self):
        self.assertTrue(classify_result(3, B, APP, error='not_allowed')[0])

    def test_wrong_state_rejected(self):
        self.assertFalse(classify_result(3, B, APP, error='42501')[0])

    def test_connection_failure_rejected(self):
        self.assertFalse(classify_result(2, B, DENIED, error='42501')[0])

    def test_client_failure_rejected(self):
        self.assertFalse(classify_result(1, B, DENIED, error='42501')[0])

    def test_partial_statement_output_rejected(self):
        self.assertFalse(classify_result(3, B+'\npartial', DENIED, error='42501')[0])

    def test_duplicate_begin_rejected(self):
        self.assertFalse(classify_result(3, B+'\n'+B, DENIED, error='42501')[0])

    def test_completed_rollback_not_expected_failure(self):
        self.assertFalse(classify_result(3, B+'\n'+E, DENIED, error='42501')[0])

    def test_expected_success(self):
        self.assertEqual(classify_result(0, B+'\n\nmember\n'+E, '', expected='member'), (True, 'member'))

    def test_success_with_error_diagnostic_rejected(self):
        self.assertFalse(classify_result(0, B+'\nmember\n'+E, DENIED, expected='member')[0])

    def test_success_with_fatal_diagnostic_rejected(self):
        self.assertFalse(classify_result(0, B+'\nmember\n'+E, 'FATAL: connection lost', expected='member')[0])

    def test_success_with_notice_allowed(self):
        self.assertTrue(classify_result(0, B+'\nmember\n'+E, 'NOTICE: fixture notice', expected='member')[0])

    def test_no_rollback_rejected(self):
        self.assertFalse(classify_result(0, B+'\nmember', '', expected='member')[0])

    def test_wrong_output_rejected(self):
        self.assertFalse(classify_result(0, B+'\nother\n'+E, '', expected='member')[0])

    def test_duplicate_end_rejected(self):
        self.assertFalse(classify_result(0, B+'\n'+E+'\n'+E, '')[0])

    def test_success_cannot_satisfy_failure(self):
        self.assertFalse(classify_result(0, B, DENIED, error='42501')[0])

    def test_multiple_primary_errors_rejected(self):
        self.assertFalse(classify_result(3, B, DENIED+APP, error='42501')[0])

    def test_fatal_after_expected_error_rejected(self):
        self.assertFalse(classify_result(3, B, DENIED+'FATAL: connection lost\n', error='42501')[0])

    def test_panic_after_expected_error_rejected(self):
        self.assertFalse(classify_result(3, B, DENIED+'PANIC: cluster failure\n', error='42501')[0])

    def test_malformed_second_error_rejected(self):
        self.assertFalse(classify_result(3, B, DENIED+'ERROR: malformed diagnostic\n', error='42501')[0])

    def test_client_error_after_expected_error_rejected(self):
        self.assertFalse(classify_result(3, B, DENIED+'psql: error: lost connection\n', error='42501')[0])

    def test_multiline_header_rejected(self):
        self.assertFalse(classify_result(3, B, 'ERROR:\n  42501: permission denied\n', error='42501')[0])

    def test_prefixed_error_on_success_rejected(self):
        self.assertFalse(classify_result(0, B+'\n'+E, 'psql:fixture.sql:5: ERROR: failure\n')[0])

    def test_notice_containing_error_text_allowed(self):
        self.assertTrue(classify_result(3, B, DENIED+'NOTICE: mentions ERROR: in text\n', error='42501')[0])

    def test_crlf_diagnostic_allowed(self):
        self.assertTrue(classify_result(3, B, DENIED.replace('\n', '\r\n'), error='42501')[0])

if __name__ == '__main__':
    unittest.main()
