#!/usr/bin/env bash
# Regression tests for migration-status.sh against Supabase CLI 3.5.0's output formats.
# Uses a stand-in CLI that replays fixtures and refuses the wrong flags.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../migration-status.sh"
fixtures="$here/fixtures"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Values that appear in fixtures and must never reach the log, outputs or summary.
SECRETS=("SECRETPASSWORD" "abcdefghijklmnopqrst" "pooler.supabase.com")

cat >"$work/supabase" <<'EOF'
#!/usr/bin/env bash
# Stand-in for `supabase migration list --remote --output-format json` (CLI 3.5.0).
args="$*"
case " $args " in *" -o "*|*" --output json "*|*" --output=json "*)
  echo "stand-in CLI: '-o/--output json' is the legacy status-variables flag, not JSON output" >&2; exit 97 ;; esac
[ "$args" = "migration list --remote --output-format json" ] || { echo "stand-in CLI: unexpected args: $args" >&2; exit 98; }
echo "A new version of Supabase CLI is available: v3.6.0 (currently installed v3.5.0)" >&2
cat "$FIXTURE"
exit "${FIXTURE_EXIT:-0}"
EOF
chmod +x "$work/supabase"

passed=0
failed=0

run_case() {
  local name="$1" fixture="$2" want_exit="$3" want_outputs="$4" want_log="$5" fixture_exit="${6:-0}"
  : >"$work/out"; : >"$work/summary"
  FIXTURE="$fixtures/$fixture" FIXTURE_EXIT="$fixture_exit" SUPABASE_BIN="$work/supabase" \
    GITHUB_OUTPUT="$work/out" GITHUB_STEP_SUMMARY="$work/summary" \
    bash "$script" >"$work/log" 2>&1
  local code=$? problems=()
  [ "$code" = "$want_exit" ] || problems+=("exit $code, want $want_exit")
  local outputs
  outputs="$(tr '\n' ' ' <"$work/out" | sed 's/ $//')"
  [ "$outputs" = "$want_outputs" ] || problems+=("outputs '$outputs', want '$want_outputs'")
  grep -qF -- "$want_log" "$work/log" || problems+=("log missing '$want_log'")
  for s in "${SECRETS[@]}"; do
    if grep -qF -- "$s" "$work/log" "$work/out" "$work/summary"; then problems+=("leaked '$s'"); fi
  done
  if [ ${#problems[@]} -eq 0 ]; then
    passed=$((passed + 1)); echo "ok   - $name"
  else
    failed=$((failed + 1)); echo "FAIL - $name: ${problems[*]}"; sed 's/^/       | /' "$work/log"
  fi
}

#        name                                                fixture                              exit outputs                                          expected log text                               cli exit
run_case "3.5.0 JSON: fresh database, 1 pending"             list-3.5.0-pending.json              0    "applied=0 pending=1 unknown=0 out_of_order=0"   "0 applied, 1 pending"
run_case "3.5.0 JSON: up to date"                            list-3.5.0-applied.json              0    "applied=1 pending=0 unknown=0 out_of_order=0"   "1 applied, 0 pending"
run_case "3.5.0 JSON: next migration pending"                list-3.5.0-next-pending.json         0    "applied=1 pending=1 unknown=0 out_of_order=0"   "1 applied, 1 pending"
run_case "3.5.0 JSON: no migrations anywhere"                list-3.5.0-empty.json                0    "applied=0 pending=0 unknown=0 out_of_order=0"   "0 applied, 0 pending"
run_case "unexpected history: migration only in database"   list-3.5.0-unknown.json              1    "applied=1 pending=0 unknown=1 out_of_order=0"   "aren't in this repo"
run_case "unexpected history: unknown plus a pending one"    list-3.5.0-unknown-and-pending.json  1    "applied=0 pending=1 unknown=1 out_of_order=0"   "Nothing will be applied"
run_case "unexpected history: pending older than applied"    list-3.5.0-out-of-order.json         1    "applied=1 pending=1 unknown=0 out_of_order=1"   "older than the newest migration"
run_case "regression: text table on stdout fails safely"     text-table.txt                       1    ""                                               "doesn't start with '{'"
run_case "CLI error: only the error code is shown"           error-3.5.0.json                     1    ""                                               "CLI error code: DbConnectError"            1
run_case "two JSON documents are refused"                    two-documents.jsonl                  1    ""                                               "expected one JSON document, got 2"
run_case "wrong shape is refused without echoing it"         wrong-shape.json                     1    ""                                               "isn't the expected shape"
run_case "non-numeric version is refused"                    bad-version.json                     1    ""                                               "isn't the expected shape"
run_case "row with neither side is refused"                  empty-row.json                       1    ""                                               "isn't the expected shape"

# The summary table for the fresh-database case
FIXTURE="$fixtures/list-3.5.0-pending.json" SUPABASE_BIN="$work/supabase" GITHUB_OUTPUT=/dev/null \
  GITHUB_STEP_SUMMARY="$work/summary" bash "$script" >/dev/null 2>&1
if grep -qF '| 20261211000000 | yes | **no** |' "$work/summary"; then
  passed=$((passed + 1)); echo "ok   - summary lists the pending migration"
else
  failed=$((failed + 1)); echo "FAIL - summary lists the pending migration"; cat "$work/summary"
fi

# Unexpected history still writes the summary, so the failure can be diagnosed
FIXTURE="$fixtures/list-3.5.0-unknown.json" SUPABASE_BIN="$work/supabase" GITHUB_OUTPUT=/dev/null \
  GITHUB_STEP_SUMMARY="$work/summary" bash "$script" >/dev/null 2>&1
if grep -qF '| 20261212000000 | no | yes |' "$work/summary"; then
  passed=$((passed + 1)); echo "ok   - summary lists the migration that's only in the database"
else
  failed=$((failed + 1)); echo "FAIL - summary lists the migration that's only in the database"; cat "$work/summary"
fi

echo "migration-status: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
