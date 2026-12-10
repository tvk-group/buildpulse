"""Pure result classification for isolated membership SQL tests."""
import re

TARGET_BEGIN = 'TVK_MEMBERSHIP_ASSERTION_BEGIN_V1'
TARGET_END = 'TVK_MEMBERSHIP_ROLLBACK_COMPLETE_V1'

def primary_diagnostics(stderr):
    # psql may prefix client or server diagnostics with its own location.
    # Use splitlines so whitespace cannot join distinct diagnostic lines.
    pattern = re.compile(r'^(?:psql:(?:[^\r\n]*?:)?[ \t]*)?(?:ERROR|FATAL|PANIC):', re.IGNORECASE)
    return [line for line in stderr.splitlines() if pattern.match(line)]

def matches_expected_error(returncode, stderr, expected):
    if returncode == 0:
        return False
    # Count every primary diagnostic before parsing the expected server error.
    # A valid ERROR must not hide a second malformed, fatal or client error.
    diagnostics = primary_diagnostics(stderr)
    if len(diagnostics) != 1:
        return False
    match = re.fullmatch(r'ERROR:[ \t]+([0-9A-Z]{5}):[ \t]+([^\r\n]*)', diagnostics[0])
    if match is None:
        return False
    state, message = match.groups()
    if re.fullmatch(r'[0-9A-Z]{5}', expected):
        return state == expected
    return state == ('22023' if expected == 'invalid_member_list' else 'P0001') and message == expected

def classify_result(returncode, stdout, stderr, expected=None, error=None):
    """Fail closed unless the intended statement was reached.

    psql -X -Atq reads noninteractive stdin with ON_ERROR_STOP. Exit 3 is
    a SQL/script error; connection and fatal client errors are not evidence.
    Markers are emitted by psql, not by SQL fixtures.
    """
    lines = stdout.strip().splitlines()
    if not lines or lines[0] != TARGET_BEGIN or lines.count(TARGET_BEGIN) != 1:
        return False, stdout.strip()
    if error is not None:
        output = '\n'.join(lines[1:]).strip()
        return (returncode == 3 and TARGET_END not in lines
                and not output and matches_expected_error(returncode, stderr, error)), output
    if lines[-1] != TARGET_END or lines.count(TARGET_END) != 1:
        return False, stdout.strip()
    output = '\n'.join(lines[1:-1]).strip()
    # A zero exit status does not override a primary server error diagnostic.
    primary_error = primary_diagnostics(stderr)
    return (returncode == 0 and not primary_error
            and (expected is None or output == expected)), output
