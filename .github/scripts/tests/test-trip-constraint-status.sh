#!/usr/bin/env bash
set -euo pipefail
scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
export CHECKS_FILE="$temp/checks.md"
export PSQL_BIN="$temp/psql"
export SUPABASE_POOLER_FILE="$temp/pooler-url"
export SUPABASE_DB_PASSWORD='test-password'
printf '%s' 'postgres://test-user@test-host:5432/test-db' > "$SUPABASE_POOLER_FILE"

cat > "$PSQL_BIN" <<'BASH'
#!/usr/bin/env bash
set -eu
[[ $# == 12 && $1 == --no-psqlrc && $2 == --quiet && $3 == --tuples-only && $4 == --no-align \
  && $5 == '--field-separator=|' && $6 == --set=ON_ERROR_STOP=1 \
  && $7 == --dbname && $8 == 'postgres://test-user@test-host:5432/test-db' \
  && $9 == '--command=BEGIN READ ONLY; SET LOCAL statement_timeout = 15000' \
  && ${10} == --file && -f ${11} && ${12} == '--command=ROLLBACK' ]]
[[ $PGPASSWORD == 'test-password' && $PGSSLMODE == require ]]
printf '%s\n' 'SECRET_FROM_CLIENT_ERROR' >&2
[[ ${SCENARIO:-} != command-error ]] || exit 1
printf '%s\n' "$RESPONSE"
BASH
chmod +x "$PSQL_BIN"

run() {
  local name="$1" expected="$2" output rc=0
  export RESPONSE="$3"
  output=$(bash "$scripts/trip-constraint-status.sh") || rc=$?
  if [[ $rc != "$expected" || $output == *SECRET_FROM_CLIENT_ERROR* || $output == *SECRET_FROM_RESPONSE* ]]; then
    printf 'FAIL - %s\n' "$name"
    exit 1
  fi
  printf 'ok   - %s\n' "$name"
}

run 'clean audit succeeds' 0 '2|0|0|0|0'
run 'unvalidated check fails even on clean data' 1 '2|0|0|0|1'
run 'legacy values fail even before constraints are installed' 1 '2|1|0|0|0'
run 'unexpected shape stays private' 1 '2|0|SECRET_FROM_RESPONSE'
SCENARIO=command-error run 'query errors stay private' 1 '2|0|0|0|0'
grep -Fq '1 unvalidated constraints' "$CHECKS_FILE"
echo "trip-constraint-status: 5 passed"
