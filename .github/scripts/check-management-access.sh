#!/usr/bin/env bash
# Checks the access token can read each Supabase Management API endpoint the workflows use,
# and explains any that it can't. Prints HTTP status codes and Supabase's error message only;
# response bodies (which can contain connection details and auth secrets) are never printed.
#
# Usage: check-management-access.sh <check>...
#   project  GET /v1/projects/{ref}                       status and region
#   pooler   GET /v1/projects/{ref}/config/database/pooler IPv4 pooler address; `supabase link` needs it,
#                                                          because GitHub runners have no IPv6
#   auth     GET /v1/projects/{ref}/config/auth           anonymous sign-in setting
# Needs SUPABASE_ACCESS_TOKEN and PROJECT_REF in the environment.
set -euo pipefail

api="https://api.supabase.com/v1/projects/$PROJECT_REF"
failed=0

probe() {
  local name="$1" path="$2" why="$3" body code msg
  body="$(mktemp)"
  code=$(curl -sS -o "$body" -w '%{http_code}' -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" "$api$path" || echo "000")
  if [ "$code" = "200" ]; then
    echo "✓ $name: readable"
    echo "| Token can read $name | yes |" >>"${CHECKS_FILE:-/dev/null}"
  else
    msg=$(jq -r '.message // .error // empty' "$body" 2>/dev/null | head -c 200 || true)
    echo "::error title=Access token::Can't read $name (HTTP $code${msg:+: $msg}). $why"
    echo "| Token can read $name | **no** (HTTP $code) |" >>"${CHECKS_FILE:-/dev/null}"
    failed=1
  fi
  rm -f "$body"
}

for check in "$@"; do
  case "$check" in
    project) probe "the project" "" "Check the token belongs to an account with access to this project." ;;
    pooler) probe "the connection pooler config" "/config/database/pooler" \
      "Without it, supabase link can't record the IPv4 pooler and every database command fails with 'IPv6 is not supported'. Give the token permission to read the project's database configuration." ;;
    auth) probe "the auth config" "/config/auth" \
      "Give the token permission to read the project's auth configuration, or check anonymous sign-ins by hand." ;;
    *) echo "::error::Unknown check '$check'"; exit 2 ;;
  esac
done

exit "$failed"
