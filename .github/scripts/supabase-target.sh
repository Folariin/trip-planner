#!/usr/bin/env bash
# Decides whether a job may touch the project it was given, and refuses anything ambiguous.
# Runs after load-target-settings.sh. Never prints secret values.
#
# Inputs (environment variables):
#   TARGET_ENV           development | production (the GitHub environment the job runs in)
#   VAR_TARGET           vars.SUPABASE_TARGET, set on each GitHub environment to its own name
#   CANDIDATE_REF        the project ref loaded for this target
#   PRODUCTION_REF       vars.SUPABASE_PRODUCTION_PROJECT_REF, a repository variable naming the
#                        production project, so any job can tell production apart
#   SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD (loaded for this target)
# Output: PROJECT_REF appended to $GITHUB_ENV.
set -euo pipefail

fail() { echo "::error title=Supabase target::$1"; exit 1; }
ref="${CANDIDATE_REF:-}"

case "${TARGET_ENV:-}" in
  development)
    [ "${VAR_TARGET:-}" = "development" ] ||
      fail "The development environment must set the variable SUPABASE_TARGET=development. See docs/ARCHITECTURE.md#environments."
    [ -n "$ref" ] ||
      fail "No development project: set the variable SUPABASE_DEV_PROJECT_REF on the development environment."
    [ -n "${PRODUCTION_REF:-}" ] ||
      fail "Set the repository variable SUPABASE_PRODUCTION_PROJECT_REF, so development jobs can check they aren't pointed at production."
    [ "$ref" != "$PRODUCTION_REF" ] ||
      fail "SUPABASE_DEV_PROJECT_REF is the production project. A development job will never touch production."
    ;;
  production)
    if [ -n "${VAR_TARGET:-}" ] && [ "$VAR_TARGET" != "production" ]; then
      fail "SUPABASE_TARGET is '$VAR_TARGET' but this job targets production. Check which environment the variable is set on."
    fi
    [ -n "${VAR_TARGET:-}" ] ||
      echo "::warning title=Supabase target::Set the variable SUPABASE_TARGET=production on the production environment to guard against mix-ups."
    [ -n "$ref" ] || fail "No project ref for production: set SUPABASE_PROJECT_REF as an environment variable or secret."
    if [ -n "${PRODUCTION_REF:-}" ]; then
      [ "$ref" = "$PRODUCTION_REF" ] ||
        fail "The production environment's project ref doesn't match the repository variable SUPABASE_PRODUCTION_PROJECT_REF."
    else
      echo "::warning title=Supabase target::Set the repository variable SUPABASE_PRODUCTION_PROJECT_REF to the production project ref. Development jobs need it to refuse production."
    fi
    ;;
  *)
    fail "Unknown target environment '${TARGET_ENV:-}'. Use development or production."
    ;;
esac

[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || fail "No access token for $TARGET_ENV. See docs/ARCHITECTURE.md#environments for the setting names."
[ -n "${SUPABASE_DB_PASSWORD:-}" ] || fail "No database password for $TARGET_ENV. See docs/ARCHITECTURE.md#environments for the setting names."
[[ "$ref" =~ ^[a-z]{20}$ ]] || fail "The project ref doesn't look like a Supabase project ref (20 lowercase letters)."

echo "PROJECT_REF=$ref" >>"$GITHUB_ENV"
echo "Target: $TARGET_ENV"
