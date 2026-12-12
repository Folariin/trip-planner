#!/usr/bin/env bash
# Read only the health and Auth fields needed by deployment and infra verification.
set -euo pipefail

api="https://api.supabase.com/v1/projects/$PROJECT_REF"
report="${CHECKS_FILE:-/dev/null}"
body=$(mktemp)
trap 'rm -f "$body"' EXIT

read_management() {
  local code
  if ! code=$(curl -sS --max-time 20 -o "$body" -w '%{http_code}' \
    -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" "$api$1") || [[ "$code" != 200 ]]; then
    echo "::error title=Supabase health::Can't read $2 (HTTP ${code:-unavailable})."
    exit 1
  fi
}

read_management "" "project status"
if ! jq -e '.status == "ACTIVE_HEALTHY"' "$body" >/dev/null; then
  echo "::error title=Supabase health::The project is not ACTIVE_HEALTHY. Check its status in the Supabase dashboard."
  exit 1
fi
echo '| Project status | ACTIVE_HEALTHY |' | tee -a "$report"

read_management "/config/auth" "Auth settings"
if ! jq -e '.external_anonymous_users_enabled == true and (.disable_signup == false or .disable_signup == null)' "$body" >/dev/null; then
  echo "::error title=Supabase health::Anonymous sign-ins and new sign-ups must be enabled."
  exit 1
fi
echo '| Anonymous sign-ins and sign-ups | enabled |' | tee -a "$report"
captcha=$(jq -r 'if (.security_captcha_enabled | type) == "boolean" then .security_captcha_enabled else "unknown" end' "$body")
echo "| CAPTCHA | $captcha |" | tee -a "$report"
