#!/usr/bin/env bash
# Hands one environment's Supabase settings to the rest of a job, via $GITHUB_ENV.
#
# Each workflow has one "Load … settings" step per target, guarded by `if:` on TARGET_ENV, and
# each step references only its own target's secret and variable names. A development job
# therefore never evaluates a production secret expression, so it can't inherit repo-level
# production credentials when a development setting is missing: it gets an empty value and
# fails in supabase-target.sh instead.
#
# Inputs: LOAD_PROJECT_REF, LOAD_ACCESS_TOKEN, LOAD_DB_PASSWORD (may be empty; validated later).
# Output: CANDIDATE_REF, SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD in $GITHUB_ENV.
# Values are never printed. Values containing line breaks are refused, so they can't inject
# extra variables into $GITHUB_ENV.
set -euo pipefail

for name in LOAD_PROJECT_REF LOAD_ACCESS_TOKEN LOAD_DB_PASSWORD; do
  value="${!name:-}"
  if [[ "$value" == *$'\n'* || "$value" == *$'\r'* ]]; then
    echo "::error title=Supabase settings::$name contains a line break. Re-enter the value without one."
    exit 1
  fi
done

{
  echo "CANDIDATE_REF=${LOAD_PROJECT_REF:-}"
  echo "SUPABASE_ACCESS_TOKEN=${LOAD_ACCESS_TOKEN:-}"
  echo "SUPABASE_DB_PASSWORD=${LOAD_DB_PASSWORD:-}"
} >>"$GITHUB_ENV"
echo "Loaded settings for ${TARGET_ENV:-unknown}."
