#!/usr/bin/env bash
# Offline, disposable Phase 9 review lane; never a production migration.
set -euo pipefail
umask 077
fail() { printf '%s\n' "$1" >&2; exit 2; }
[[ $# == 4 ]] || fail 'Usage: bash scripts/run_phase9_isolated_pg17.sh REVIEWED_SHA PG17_BIN APPROVED_PYTHON APPROVED_DRIVER_VERSION'
revision=$1
pg_bin=$2
python_bin=$3
driver_version=$4
[[ "$revision" =~ ^[a-f0-9]{40}$ ]] || fail 'Exact reviewed commit required'
[[ "$pg_bin" == /* && "$python_bin" == /* && -x "$python_bin" ]] || fail 'Explicit approved toolchain paths required'
[[ "$driver_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.a-zA-Z0-9+-]*)?$ ]] || fail 'Explicit approved psycopg version required'
[[ "$(id -u)" != 0 ]] || fail 'Run as non-root fixture operator'
root="$(pwd -P)"
# No remote access, package acquisition or dependency installation.
# Run only in a separately approved, exact-revision pristine checkout.
for cmd in initdb pg_ctl createdb psql; do
  [[ -x "$pg_bin/$cmd" ]] || fail "Missing approved PostgreSQL binary: $cmd"
  version="$(LC_ALL=C "$pg_bin/$cmd" --version)"
  [[ "$version" =~ ^(initdb|pg_ctl|createdb|psql)[[:space:]]\(PostgreSQL\)[[:space:]]17\.[0-9]+([[:space:]].*)?$ ]] || fail 'PostgreSQL 17 required'
done
cluster="$(mktemp -d /tmp/buildpulse-phase9.XXXXXXXX)"
clean_env() {
  env -i PATH=/usr/bin:/bin HOME="$cluster" LC_ALL=C "$@"
}
cleanup() {
  rc=$?
  trap - EXIT
  if [[ -s "$cluster/data/postmaster.pid" ]]; then
    if ! clean_env "$pg_bin/pg_ctl" -D "$cluster/data" -m fast -w -t 30 stop; then
      printf '%s\n' 'Disposable cluster shutdown failed; retain for operator inspection' >&2
      exit 1
    fi
  fi
  rm -rf -- "$cluster"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# The archive prefers psycopg 3; require that exact approved driver.
# No fallback to psycopg2, user site-packages or ambient Python configuration.
clean_env "$python_bin" -I -B -c 'import importlib.metadata as m,sys,psycopg; assert m.version("psycopg")==sys.argv[1] and psycopg.__version__==sys.argv[1], "approved driver version mismatch"' "$driver_version"
clean_env "$python_bin" -I -B "$root/scripts/aws_source_preflight.py" --root "$root" --revision "$revision"
mkdir "$cluster/socket"
clean_env "$pg_bin/initdb" -D "$cluster/data" -U postgres --auth-local=trust --auth-host=reject --no-locale --encoding=UTF8
clean_env "$pg_bin/pg_ctl" -D "$cluster/data" -l "$cluster/postgres.log" -w -t 30 \
  -o "-c listen_addresses='' -c unix_socket_directories='$cluster/socket' -p 55433" start
server_version="$(clean_env "$pg_bin/psql" -X -w -v ON_ERROR_STOP=1 -Atq -h "$cluster/socket" -p 55433 -U postgres -d postgres -c 'SHOW server_version_num')"
[[ "$server_version" =~ ^17[0-9]{4}$ ]] || fail 'Expected PostgreSQL 17 private cluster'
clean_env "$pg_bin/createdb" -h "$cluster/socket" -p 55433 -U postgres -w phase9_regression_ci
printf '%s\n' 'REVIEW ONLY: suite includes baseline defect reproduction and proposed guard cases; a pass is not release authorization.'
clean_env env PHASE9_ALLOW_RESET=local-fixtures-only \
  "PHASE9_TEST_DSN=host=$cluster/socket port=55433 dbname=phase9_regression_ci user=postgres" \
  "$python_bin" -I -B "$root/supabase/review/2026-12-07/phase9_behavior_review/test_phase9.py"
printf '%s\n' 'Phase 9 review suite completed; production_apply_authorized=false'
