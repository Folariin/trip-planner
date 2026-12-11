#!/usr/bin/env bash
# Tests for load-target-settings.sh: passes values on without printing them, and refuses values
# that could inject extra variables into $GITHUB_ENV.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../load-target-settings.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
passed=0
failed=0

check() {
  local name="$1" want_exit="$2" want_env="$3"; shift 3
  : >"$work/env"
  env -i PATH="$PATH" GITHUB_ENV="$work/env" TARGET_ENV=development "$@" bash "$script" >"$work/log" 2>&1
  local code=$? got problems=()
  got="$(tr '\n' ' ' <"$work/env" | sed 's/ $//')"
  [ "$code" = "$want_exit" ] || problems+=("exit $code, want $want_exit")
  [ "$got" = "$want_env" ] || problems+=("GITHUB_ENV '$got', want '$want_env'")
  if grep -qE "sekret|tok3n" "$work/log"; then problems+=("printed a value"); fi
  if [ ${#problems[@]} -eq 0 ]; then passed=$((passed + 1)); echo "ok   - $name"
  else failed=$((failed + 1)); echo "FAIL - $name: ${problems[*]}"; sed 's/^/       | /' "$work/log"; fi
}

check "passes the three values on"   0 "CANDIDATE_REF=zyxwvutsrqponmlkjihg SUPABASE_ACCESS_TOKEN=tok3n SUPABASE_DB_PASSWORD=sekret" \
  LOAD_PROJECT_REF=zyxwvutsrqponmlkjihg LOAD_ACCESS_TOKEN=tok3n LOAD_DB_PASSWORD=sekret
check "missing values stay empty (no fallback)" 0 "CANDIDATE_REF= SUPABASE_ACCESS_TOKEN= SUPABASE_DB_PASSWORD="
check "line break can't inject a variable" 1 "" \
  LOAD_PROJECT_REF=zyxwvutsrqponmlkjihg LOAD_ACCESS_TOKEN=tok3n "LOAD_DB_PASSWORD=sekret
SUPABASE_DB_PASSWORD=production"

echo "load-target-settings: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
