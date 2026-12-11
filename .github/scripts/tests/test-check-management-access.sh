#!/usr/bin/env bash
# Tests for check-management-access.sh with a stand-in curl: reports status and Supabase's
# message for each endpoint, and never prints response bodies.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../check-management-access.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cat >"$work/curl" <<'STUB'
#!/usr/bin/env bash
out=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; -w|-H) shift 2 ;; -sS) shift ;; *) url="$1"; shift ;; esac; done
code_for() { case "$1" in pooler) echo "${POOLER_CODE:-200}" ;; auth) echo "${AUTH_CODE:-200}" ;; *) echo "${PROJECT_CODE:-200}" ;; esac; }
case "$url" in */config/database/pooler) k=pooler ;; */config/auth) k=auth ;; *) k=project ;; esac
c=$(code_for "$k")
if [ "$c" = "200" ]; then printf '{"connection_string":"postgres://SECRET-BODY@host","smtp_pass":"SECRET-BODY"}' >"$out"
else printf '{"message":"Missing required permission(s): %s_read"}' "$k" >"$out"; fi
printf '%s' "$c"
STUB
chmod +x "$work/curl"
passed=0
failed=0

check() {
  local name="$1" want_exit="$2" want_log="$3"; shift 3
  env PATH="$work:$PATH" PROJECT_REF=abcdefghijklmnopqrst SUPABASE_ACCESS_TOKEN=token "$@" \
    bash "$script" project pooler auth >"$work/log" 2>&1
  local code=$? problems=()
  [ "$code" = "$want_exit" ] || problems+=("exit $code, want $want_exit")
  grep -qF -- "$want_log" "$work/log" || problems+=("log missing '$want_log'")
  if grep -qF "SECRET-BODY" "$work/log"; then problems+=("printed a response body"); fi
  if [ ${#problems[@]} -eq 0 ]; then passed=$((passed + 1)); echo "ok   - $name"
  else failed=$((failed + 1)); echo "FAIL - $name: ${problems[*]}"; sed 's/^/       | /' "$work/log"; fi
}

check "everything readable"                  0 "✓ the auth config: readable"
check "pooler permission missing"            1 "HTTP 403: Missing required permission(s): pooler_read" POOLER_CODE=403
check "auth permission missing"              1 "HTTP 403: Missing required permission(s): auth_read"   AUTH_CODE=403
check "project unreachable"                  1 "Can't read the project (HTTP 404"                      PROJECT_CODE=404

echo "check-management-access: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
