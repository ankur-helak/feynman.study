#!/usr/bin/env bash
set -euo pipefail
# Disposable LOCAL PostgreSQL cluster. Never uses project database credentials.
pg_test_bin="${PG_TEST_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
pg_test_dir=$(mktemp -d /tmp/feynman-rls.XXXXXX)
cleanup() {
  "$pg_test_bin/pg_ctl" -D "$pg_test_dir/db" -m immediate stop >/dev/null 2>&1 || true
  # Only the freshly created, randomly named test directory is removed.
  rm -rf "$pg_test_dir"
}
trap cleanup EXIT
"$pg_test_bin/initdb" -D "$pg_test_dir/db" -A trust --no-locale >/dev/null
"$pg_test_bin/pg_ctl" -D "$pg_test_dir/db" -l "$pg_test_dir/server.log" -o "-k $pg_test_dir -p 55439 -h ''" -w start >/dev/null
pg_test_psql=("$pg_test_bin/psql" -X -h "$pg_test_dir" -p 55439 -d postgres -v ON_ERROR_STOP=1)
"${pg_test_psql[@]}" -f supabase/tests/bootstrap.sql >/dev/null
for migration in supabase/migrations/*.sql; do
  "${pg_test_psql[@]}" -f "$migration" >/dev/null
done
"${pg_test_psql[@]}" -f supabase/tests/rls.sql
"${pg_test_psql[@]}" -f supabase/tests/learning-progress.sql
