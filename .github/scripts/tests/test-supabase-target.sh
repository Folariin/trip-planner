#!/usr/bin/env bash
# Tests for supabase-target.sh: which project a job may touch. A development job must never
# be pointed at production, and must fail if its own settings are missing.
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
  env -i PATH="$PATH" GITHUB_ENV="$work/env" SUPABASE_ACCESS_TOKEN=tok3n-value SUPABASE_DB_PASSWORD=dbpassw0rd-value "$@" \
    bash "$script" >"$work/log" 2>&1
  local code=$? ref problems=()
  ref="$(sed -n 's/^PROJECT_REF=//p' "$work/env")"
  [ "$code" = "$want_exit" ] || problems+=("exit $code, want $want_exit")
  [ "$ref" = "$want_ref" ] || problems+=("PROJECT_REF '$ref', want '$want_ref'")
  grep -qF -- "$want_log" "$work/log" || problems+=("log missing '$want_log'")
  if grep -qE "tok3n-value|dbpassw0rd-value" "$work/log"; then problems+=("leaked a secret"); fi
  if [ ${#problems[@]} -eq 0 ]; then passed=$((passed + 1)); echo "ok   - $name"
  else failed=$((failed + 1)); echo "FAIL - $name: ${problems[*]}"; sed 's/^/       | /' "$work/log"; fi
}

# Production
check "production, fully configured"                       0 "$PROD" "Target: production"                   TARGET_ENV=production VAR_TARGET=production CANDIDATE_REF=$PROD PRODUCTION_REF=$PROD
check "production without the production-ref variable"     0 "$PROD" "Set the repository variable SUPABASE_PRODUCTION_PROJECT_REF" TARGET_ENV=production VAR_TARGET=production CANDIDATE_REF=$PROD
check "production without SUPABASE_TARGET (warns)"         0 "$PROD" "Set the variable SUPABASE_TARGET"     TARGET_ENV=production CANDIDATE_REF=$PROD PRODUCTION_REF=$PROD
check "production ref doesn't match the production var"    1 ""      "doesn't match the repository variable" TARGET_ENV=production VAR_TARGET=production CANDIDATE_REF=$DEV PRODUCTION_REF=$PROD
check "production with a development marker"               1 ""      "SUPABASE_TARGET is 'development'"     TARGET_ENV=production VAR_TARGET=development CANDIDATE_REF=$PROD PRODUCTION_REF=$PROD
check "production with no ref"                             1 ""      "No project ref for production"        TARGET_ENV=production VAR_TARGET=production PRODUCTION_REF=$PROD

# Development
check "development, fully configured"                      0 "$DEV"  "Target: development"                  TARGET_ENV=development VAR_TARGET=development CANDIDATE_REF=$DEV PRODUCTION_REF=$PROD
check "development pointed at the production project"      1 ""      "is the production project"            TARGET_ENV=development VAR_TARGET=development CANDIDATE_REF=$PROD PRODUCTION_REF=$PROD
check "development without the production-ref variable"    1 ""      "Set the repository variable SUPABASE_PRODUCTION_PROJECT_REF" TARGET_ENV=development VAR_TARGET=development CANDIDATE_REF=$DEV
check "development with nothing configured"                1 ""      "must set the variable SUPABASE_TARGET=development" TARGET_ENV=development PRODUCTION_REF=$PROD
check "development without a marker"                      1 ""      "must set the variable SUPABASE_TARGET=development" TARGET_ENV=development CANDIDATE_REF=$DEV PRODUCTION_REF=$PROD
check "development without its own ref"                    1 ""      "set the variable SUPABASE_DEV_PROJECT_REF" TARGET_ENV=development VAR_TARGET=development PRODUCTION_REF=$PROD
check "development without its own password"               1 ""      "No database password for development" TARGET_ENV=development VAR_TARGET=development CANDIDATE_REF=$DEV PRODUCTION_REF=$PROD SUPABASE_DB_PASSWORD=
check "development without its own access token"           1 ""      "No access token for development"      TARGET_ENV=development VAR_TARGET=development CANDIDATE_REF=$DEV PRODUCTION_REF=$PROD SUPABASE_ACCESS_TOKEN=

# Both
check "malformed ref"                                      1 ""      "doesn't look like a Supabase project ref" TARGET_ENV=production VAR_TARGET=production CANDIDATE_REF=not-a-ref
check "unknown environment"                                1 ""      "Unknown target environment 'staging'" TARGET_ENV=staging

echo "supabase-target: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
