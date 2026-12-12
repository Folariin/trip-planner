#!/usr/bin/env bash
# Run only after the workflow has checked and linked the intended target.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pooler_file="${SUPABASE_POOLER_FILE:-supabase/.temp/pooler-url}"

fail() {
  echo "::error title=Trip constraint audit::$1"
  exit 1
}

[[ -s "$pooler_file" && -n "${SUPABASE_DB_PASSWORD:-}" ]] ||
  fail 'The linked pooler or database credential is missing.'
pooler=$(< "$pooler_file")
[[ "$pooler" =~ ^postgres(ql)?://[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[0-9]+/[A-Za-z0-9_-]+(\?sslmode=require)?$ ]] ||
  fail 'Unexpected linked pooler URL. Expected a URL without credentials in the password field.'

# Reuse the linked pooler and the existing database credential. Keep credentials
# out of command arguments and raw client output out of the workflow log.
if ! counts=$(PGPASSWORD="$SUPABASE_DB_PASSWORD" PGSSLMODE=require PGCONNECT_TIMEOUT=10 \
  "${PSQL_BIN:-psql}" --no-psqlrc --quiet --tuples-only --no-align --field-separator='|' \
    --set=ON_ERROR_STOP=1 --dbname "$pooler" \
    --command='BEGIN READ ONLY; SET LOCAL statement_timeout = 15000' \
    --file "$script_dir/trip-constraint-status.sql" --command='ROLLBACK' 2>/dev/null); then
  fail 'Could not run the read-only trip audit through the linked pooler.'
fi

[[ "$counts" =~ ^(0|[1-9][0-9]*)(\|(0|[1-9][0-9]*)){4}$ ]] ||
  fail 'Unexpected response from the read-only trip audit.'
IFS='|' read -r trips names currencies destinations unvalidated <<< "$counts"
printf '| Trip constraint audit | %s trips, %s invalid names, %s unsupported currencies, %s invalid destinations, %s unvalidated constraints |\n' \
  "$trips" "$names" "$currencies" "$destinations" "$unvalidated" | tee -a "${CHECKS_FILE:-checks.md}"
if [[ "$unvalidated" != 0 || "$names" != 0 || "$currencies" != 0 || "$destinations" != 0 ]]; then
  fail 'Legacy values or unvalidated trip constraints require review. See the counts in the job summary.'
fi
