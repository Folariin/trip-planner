#!/usr/bin/env bash
# Run only after the workflow has checked and linked the intended target.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
json="$(mktemp)"
trap 'rm -f "$json"' EXIT

fail() {
  echo "::error title=Trip constraint audit::$1"
  exit 1
}

if ! "${SUPABASE_BIN:-supabase}" db query --remote --read-only --output-format json \
  --file "$script_dir/trip-constraint-status.sql" > "$json" 2>/dev/null; then
  fail 'Could not run the read-only trip audit. Check the linked target and database_read access.'
fi

if ! counts=$(jq -ers '
  if length == 1 and (.[0].rows | type == "array" and length == 1) then
    .[0].rows[0] | [.trips, .invalid_names, .invalid_currencies, .invalid_destinations, .unvalidated]
    | if all(.[]; type == "number" and . >= 0 and floor == .) then @tsv else error("counts") end
  else error("shape") end
' "$json" 2>/dev/null); then
  fail 'Unexpected response from the read-only trip audit.'
fi
read -r trips names currencies destinations unvalidated <<< "$counts"
printf '| Trip constraint audit | %s trips, %s invalid names, %s unsupported currencies, %s invalid destinations, %s unvalidated constraints |\n' \
  "$trips" "$names" "$currencies" "$destinations" "$unvalidated" | tee -a "${CHECKS_FILE:-checks.md}"
if (( unvalidated > 0 || names > 0 || currencies > 0 || destinations > 0 )); then
  fail 'Legacy values or unvalidated trip constraints require review. See the counts in the job summary.'
fi
