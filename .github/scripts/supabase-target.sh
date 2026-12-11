#!/usr/bin/env bash
# Works out which Supabase project a workflow job may touch, and refuses
# anything ambiguous. Never prints secret values.
#
# Inputs (environment variables):
#   TARGET_ENV          development | production (the GitHub environment the job runs in)
#   VAR_PROJECT_REF     vars.SUPABASE_PROJECT_REF, set on the GitHub environment
#   VAR_TARGET          vars.SUPABASE_TARGET, set on the GitHub environment to its own name
#   SECRET_PROJECT_REF  secrets.SUPABASE_PROJECT_REF (production only, for the existing setup)
#   SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD
# Output: PROJECT_REF appended to $GITHUB_ENV.
set -euo pipefail

fail() { echo "::error title=Supabase target::$1"; exit 1; }

case "${TARGET_ENV:-}" in
  development)
    # A development job must never fall back to repository-level (production) settings,
    # so it needs both variables set on the "development" environment itself.
    [ "${VAR_TARGET:-}" = "development" ] ||
      fail "The development environment must set the variable SUPABASE_TARGET=development. See docs/ARCHITECTURE.md#environments."
    [ -n "${VAR_PROJECT_REF:-}" ] ||
      fail "The development environment has no SUPABASE_PROJECT_REF variable. Create the development Supabase project first."
    ref="$VAR_PROJECT_REF"
    ;;
  production)
    if [ -n "${VAR_TARGET:-}" ] && [ "$VAR_TARGET" != "production" ]; then
      fail "SUPABASE_TARGET is '$VAR_TARGET' but this job targets production. Check which environment the variable is set on."
    fi
    [ -n "${VAR_TARGET:-}" ] ||
      echo "::warning title=Supabase target::Set the variable SUPABASE_TARGET=production on the production environment to guard against mix-ups."
    ref="${VAR_PROJECT_REF:-${SECRET_PROJECT_REF:-}}"
    [ -n "$ref" ] || fail "No project ref for production: set SUPABASE_PROJECT_REF as an environment variable or secret."
    ;;
  *)
    fail "Unknown target environment '${TARGET_ENV:-}'. Use development or production."
    ;;
esac

[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || fail "SUPABASE_ACCESS_TOKEN is not set for the $TARGET_ENV environment."
[ -n "${SUPABASE_DB_PASSWORD:-}" ] || fail "SUPABASE_DB_PASSWORD is not set for the $TARGET_ENV environment."
[[ "$ref" =~ ^[a-z]{20}$ ]] || fail "SUPABASE_PROJECT_REF doesn't look like a Supabase project ref (20 lowercase letters)."

echo "PROJECT_REF=$ref" >>"$GITHUB_ENV"
echo "Target: $TARGET_ENV"
