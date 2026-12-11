#!/usr/bin/env bash
# Tests for supabase-target.sh: which project a job may touch, and never a development
# job falling back to production settings.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../supabase-target.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
PROD=abcdefghijklmnopqrst
DEV=zyxwvutsrqponmlkjihg
passed=0
failed=0

# check <name> <want exit> <want PROJECT_REF or ""> <want log text> VAR=value...
check() {
  local name="$1" want_exit="$2" want_ref="$3" want_log="$4"; shift 4
  : >"$work/env"
  env -i PATH="$PATH" GITHUB_ENV="$work/env" SUPABASE_ACCESS_TOKEN=token SUPABASE_DB_PASSWORD=dbpassword "$@" \
    bash "$script" >"$work/log" 2>&1
  local code=$? ref problems=()
  ref="$(sed -n 's/^PROJECT_REF=//p' "$work/env")"
  [ "$code" = "$want_exit" ] || problems+=("exit $code, want $want_exit")
  [ "$ref" = "$want_ref" ] || problems+=("PROJECT_REF '$ref', want '$want_ref'")
  grep -qF -- "$want_log" "$work/log" || problems+=("log missing '$want_log'")
  if grep -qE "token|dbpassword" "$work/log"; then problems+=("leaked a secret"); fi
  if [ ${#problems[@]} -eq 0 ]; then passed=$((passed + 1)); echo "ok   - $name"
  else failed=$((failed + 1)); echo "FAIL - $name: ${problems[*]}"; sed 's/^/       | /' "$work/log"; fi
}

check "production with today's repo-level secret ref"     0 "$PROD" "Set the variable SUPABASE_TARGET" TARGET_ENV=production SECRET_PROJECT_REF=$PROD
check "production with environment variables"             0 "$PROD" "Target: production"             TARGET_ENV=production VAR_PROJECT_REF=$PROD VAR_TARGET=production
check "production variable ref wins over secret"          0 "$PROD" "Target: production"             TARGET_ENV=production VAR_PROJECT_REF=$PROD VAR_TARGET=production SECRET_PROJECT_REF=$DEV
check "production with a development marker is refused"   1 ""      "SUPABASE_TARGET is 'development'" TARGET_ENV=production VAR_TARGET=development SECRET_PROJECT_REF=$PROD
check "development never falls back to production"        1 ""      "must set the variable SUPABASE_TARGET=development" TARGET_ENV=development SECRET_PROJECT_REF=$PROD
check "development without a marker is refused"           1 ""      "must set the variable SUPABASE_TARGET=development" TARGET_ENV=development VAR_PROJECT_REF=$DEV SECRET_PROJECT_REF=$PROD
check "development without its own ref is refused"        1 ""      "has no SUPABASE_PROJECT_REF variable" TARGET_ENV=development VAR_TARGET=development SECRET_PROJECT_REF=$PROD
check "development configured properly"                   0 "$DEV"  "Target: development"            TARGET_ENV=development VAR_TARGET=development VAR_PROJECT_REF=$DEV SECRET_PROJECT_REF=$PROD
check "malformed ref is refused"                          1 ""      "doesn't look like a Supabase project ref" TARGET_ENV=production VAR_TARGET=production SECRET_PROJECT_REF=not-a-ref
check "missing password is refused"                       1 ""      "SUPABASE_DB_PASSWORD is not set" TARGET_ENV=production VAR_TARGET=production SECRET_PROJECT_REF=$PROD SUPABASE_DB_PASSWORD=
check "unknown environment is refused"                    1 ""      "Unknown target environment 'staging'" TARGET_ENV=staging

echo "supabase-target: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
