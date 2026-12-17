#!/usr/bin/env bash
# Run after the environment guard and successful linking through the IPv4 pooler.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
supabase="${SUPABASE_BIN:-supabase}"
output=$(mktemp)
trap 'rm -f "$output"' EXIT

case "${DRY_RUN:-}" in
  true) ;;
  false)
    if [[ "${GITHUB_REF:-}" != 'refs/heads/main' ]]; then
      echo '::error::Hosted writes require main.'
      exit 1
    fi
    ;;
  *) echo '::error::The deployment mode must be explicit.'; exit 1 ;;
esac

pending_migrations() {
  : > "$output"
  GITHUB_OUTPUT="$output" bash "$here/migration-status.sh" >&2 || return 1
  sed -n 's/^pending=//p' "$output"
}

before=$(pending_migrations)
[[ "$before" =~ ^[0-9]+$ ]] || { echo '::error::Missing preflight migration count.'; exit 1; }
if [[ "$DRY_RUN" == true ]]; then
  "$supabase" db push --remote --dry-run
  exit
fi

if [[ "$before" != 0 ]]; then
  "$supabase" db push --remote --yes
else
  echo "No pending migrations for $TARGET_ENV. Verifying the existing database."
fi

after=$(pending_migrations)
if [[ "$after" != 0 ]]; then
  echo "::error::Migration verification found pending or unreadable history for $TARGET_ENV."
  exit 1
fi

export CHECKS_FILE="$GITHUB_STEP_SUMMARY"
{
  echo
  echo "### Database verification: $TARGET_ENV"
  echo '| Check | Result |'
  echo '| --- | --- |'
} >> "$CHECKS_FILE"
bash "$here/check-target-health.sh"
bash "$here/trip-constraint-status.sh"
echo "All repository migrations and database checks verified for $TARGET_ENV."
