#!/usr/bin/env bash
# Exercise the real deploy script, history parser, and health/audit checks with local fakes.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../deploy-migrations.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TMP_STATE="$tmp" FIXTURES="$here/fixtures" GITHUB_REF=refs/heads/main
export GITHUB_STEP_SUMMARY="$tmp/summary" SUPABASE_POOLER_FILE="$tmp/pooler"
export PROJECT_REF=aaaaaaaaaaaaaaaaaaaa SUPABASE_ACCESS_TOKEN=test-only SUPABASE_DB_PASSWORD=test-only
export SUPABASE_BIN="$tmp/supabase" PSQL_BIN="$tmp/psql"
export PATH="$tmp:$PATH"
printf 'postgresql://postgres.test@pooler.example:5432/postgres?sslmode=require\n' > "$SUPABASE_POOLER_FILE"

cat > "$SUPABASE_BIN" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  'migration list --remote --output-format json')
    echo "$TARGET_ENV history" >> "$TMP_STATE/events"
    if [[ -f "$TMP_STATE/$TARGET_ENV.applied" ]]; then
      cat "$FIXTURES/list-3.5.0-applied.json"
    else
      cat "$FIXTURES/list-3.5.0-next-pending.json"
    fi
    ;;
  'db push --remote --yes')
    echo "$TARGET_ENV apply" >> "$TMP_STATE/events"
    [[ "${FAIL_APPLY:-}" != "$TARGET_ENV" ]] || exit 12
    if [[ "${REMAIN_PENDING:-}" != "$TARGET_ENV" ]]; then touch "$TMP_STATE/$TARGET_ENV.applied"; fi
    ;;
  'db push --remote --dry-run') echo "$TARGET_ENV dry-run" >> "$TMP_STATE/events" ;;
  *) echo 'Unexpected Supabase command' >&2; exit 13 ;;
esac
EOF

cat > "$tmp/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
while [[ "$1" != '-o' ]]; do shift; done
body="$2"
case "${!#}" in
  */config/auth)
    printf '{"external_anonymous_users_enabled":true,"disable_signup":false}\n' > "$body"
    ;;
  *)
    echo "$TARGET_ENV health" >> "$TMP_STATE/events"
    if [[ "${FAIL_VERIFY:-}" == "$TARGET_ENV" ]]; then
      printf '{"status":"INACTIVE"}\n' > "$body"
    else
      printf '{"status":"ACTIVE_HEALTHY"}\n' > "$body"
    fi
    ;;
esac
printf 200
EOF

cat > "$PSQL_BIN" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
echo "$TARGET_ENV audit" >> "$TMP_STATE/events"
echo '0|0|0|0|0'
EOF
chmod +x "$SUPABASE_BIN" "$tmp/curl" "$PSQL_BIN"

expect_events() {
  if [[ "$(cat "$tmp/events")" != "$1" ]]; then
    echo 'Unexpected deployment sequence:'
    cat "$tmp/events"
    exit 1
  fi
}

apply() {
  TARGET_ENV="$1" DRY_RUN=false bash "$script" > "$tmp/log" 2>&1
}

pipeline() {
  apply development && apply production
}

reset_fixtures() {
  rm -f "$tmp/development.applied" "$tmp/production.applied"
  : > "$tmp/events"
}

reset_fixtures
pipeline
expect_events $'development history\ndevelopment apply\ndevelopment history\ndevelopment health\ndevelopment audit\nproduction history\nproduction apply\nproduction history\nproduction health\nproduction audit'

reset_fixtures
if FAIL_APPLY=development pipeline; then echo 'Expected development apply failure'; exit 1; fi
expect_events $'development history\ndevelopment apply'

reset_fixtures
if REMAIN_PENDING=development pipeline; then echo 'Expected pending history to stop deployment'; exit 1; fi
expect_events $'development history\ndevelopment apply\ndevelopment history'

reset_fixtures
if FAIL_VERIFY=development pipeline; then echo 'Expected development verification failure'; exit 1; fi
expect_events $'development history\ndevelopment apply\ndevelopment history\ndevelopment health'

reset_fixtures
if FAIL_APPLY=production pipeline; then echo 'Expected production apply failure'; exit 1; fi
expect_events $'development history\ndevelopment apply\ndevelopment history\ndevelopment health\ndevelopment audit\nproduction history\nproduction apply'

: > "$tmp/events"
pipeline
expect_events $'development history\ndevelopment history\ndevelopment health\ndevelopment audit\nproduction history\nproduction apply\nproduction history\nproduction health\nproduction audit'

: > "$tmp/events"
if FAIL_VERIFY=production pipeline; then echo 'Expected production verification failure'; exit 1; fi
expect_events $'development history\ndevelopment history\ndevelopment health\ndevelopment audit\nproduction history\nproduction history\nproduction health'

: > "$tmp/events"
TARGET_ENV=production DRY_RUN=true GITHUB_REF=refs/pull/1/merge bash "$script" > "$tmp/log" 2>&1
expect_events $'production history\nproduction dry-run'

: > "$tmp/events"
if GITHUB_REF=refs/heads/topic apply development; then echo 'Expected non-main write refusal'; exit 1; fi
expect_events ''

echo 'ok - deployment success, apply and verification failures, safe retry, production dry run, and main-only writes'
