#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
export CHECKS_FILE="$temp/checks.md"
export SUPABASE_BIN="$temp/supabase"

cat > "$SUPABASE_BIN" <<'BASH'
#!/usr/bin/env bash
set -eu
[[ $# == 8 && $1 == db && $2 == query && $3 == --remote && $4 == --read-only \
  && $5 == --output-format && $6 == json && $7 == --file && -f $8 ]] || exit 1
printf '%s\n' 'SECRET_FROM_CLI_ERROR' >&2
[[ ${SCENARIO:-} != command-error ]] || exit 1
printf '%s\n' "$RESPONSE"
BASH
chmod +x "$SUPABASE_BIN"

run() {
  local name="$1" expected="$2" output rc=0
  export RESPONSE="$3"
  output=$(bash "$here/../trip-constraint-status.sh") || rc=$?
  if [[ $rc != "$expected" || $output == *SECRET_FROM_CLI_ERROR* || $output == *SECRET_FROM_JSON* ]]; then
    printf 'FAIL - %s\n' "$name"
    exit 1
  fi
  printf 'ok   - %s\n' "$name"
}

run 'clean audit succeeds' 0 '{"rows":[{"trips":2,"invalid_names":0,"invalid_currencies":0,"invalid_destinations":0,"unvalidated":0}]}'
run 'unvalidated check fails even on clean data' 1 '{"rows":[{"trips":2,"invalid_names":0,"invalid_currencies":0,"invalid_destinations":0,"unvalidated":1}]}'
run 'legacy values fail even before constraints are installed' 1 '{"rows":[{"trips":2,"invalid_names":1,"invalid_currencies":0,"invalid_destinations":0,"unvalidated":0}]}'
run 'unexpected shape stays private' 1 '{"rows":[{"trips":"SECRET_FROM_JSON"}]}'
SCENARIO=command-error run 'query errors stay private' 1 '{}'
grep -Fq '1 unvalidated constraints' "$CHECKS_FILE"
echo "trip-constraint-status: 5 passed"
