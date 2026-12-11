#!/usr/bin/env bash
# Compares the repo's migrations with the linked remote database's history.
# Needs the project linked first, and SUPABASE_ACCESS_TOKEN / SUPABASE_DB_PASSWORD in the environment.
# Writes applied / pending / unknown counts to $GITHUB_OUTPUT and a table to the job summary.
#
# Output format (Supabase CLI 3.5.0): `--output-format json` makes the command write exactly one
# JSON object to stdout, and send notices (update checks, "Target: …") to stderr:
#   {"migrations":[{"local":"20261211000000","remote":"","time":"2026-12-11 00:00:00"}],
#    "message":"Migrations listed","target":{…}}
# `local`/`remote` are "" when that side doesn't have the migration.
# Note: `-o json` is NOT the same flag. It's the legacy `--output` setting and leaves this
# command printing its text table, which is what broke the first version of this script.
#
# History must be "expected" or this script fails, so a workflow stops before any dry run or
# apply. Unexpected means either:
#   - the database has migrations the repo doesn't (someone changed it outside this repo, or the
#     repo is behind), or
#   - a pending migration is older than one already applied (out of order: `db push` would
#     refuse it, or apply it out of sequence).
# Counts and the summary table are still written first, so the failure can be diagnosed.
#
# Safety: the raw output is never printed, because `target` and error messages identify the
# project and connection. On unexpected output, only its shape is described.
set -euo pipefail

SUPABASE_BIN="${SUPABASE_BIN:-supabase}"

json="$(mktemp)"
trap 'rm -f "$json"' EXIT

fail() {
  echo "::error title=Migration status::$1"
  exit 1
}

describe_output() {
  local lines bytes first
  lines=$(wc -l <"$json" | tr -d ' ')
  bytes=$(wc -c <"$json" | tr -d ' ')
  first=$(head -c 1 "$json" | tr -c '[:print:]' '?')
  case "$first" in
    "{") echo "$lines line(s), $bytes bytes, starts like JSON but isn't the expected shape" ;;
    "") echo "nothing on stdout" ;;
    *) echo "$lines line(s), $bytes bytes, doesn't start with '{' (looks like text, not JSON)" ;;
  esac
}

if ! "$SUPABASE_BIN" migration list --remote --output-format json >"$json"; then
  # In JSON mode the CLI reports errors as JSON on stdout; show only the error code.
  code=$(jq -r 'select(type == "object") | .code // empty' "$json" 2>/dev/null | head -c 64 || true)
  fail "Couldn't read the remote migration history${code:+ (CLI error code: $code)}. The CLI's own messages are above. Check the database password and that the project isn't paused."
fi

# Exactly one JSON object, with a migrations array of {local, remote} digit-only strings.
docs=$(jq -s 'length' "$json" 2>/dev/null) || fail "Unexpected output from 'supabase migration list': $(describe_output)."
[ "$docs" = "1" ] || fail "Unexpected output from 'supabase migration list': expected one JSON document, got $docs."
jq -e '
  type == "object"
  and (.migrations | type == "array")
  and all(.migrations[];
        type == "object"
        and (.local | type == "string" and test("^[0-9]*$"))
        and (.remote | type == "string" and test("^[0-9]*$"))
        and (.local != "" or .remote != ""))
' "$json" >/dev/null || fail "Unexpected output from 'supabase migration list': $(describe_output)."

applied=$(jq '[.migrations[] | select(.local != "" and .remote != "")] | length' "$json")
pending=$(jq '[.migrations[] | select(.local != "" and .remote == "")] | length' "$json")
unknown=$(jq '[.migrations[] | select(.local == "" and .remote != "")] | length' "$json")
# Pending migrations older than the newest one the database already has.
out_of_order=$(jq '
  ([.migrations[] | select(.remote != "") | .remote | tonumber] | max) as $newest
  | if $newest == null then 0
    else [.migrations[] | select(.local != "" and .remote == "") | select((.local | tonumber) < $newest)] | length
    end' "$json")

{
  echo "applied=$applied"
  echo "pending=$pending"
  echo "unknown=$unknown"
  echo "out_of_order=$out_of_order"
} >>"$GITHUB_OUTPUT"

{
  echo "#### Migrations: $applied applied, $pending pending, $unknown only in the database, $out_of_order out of order"
  echo
  echo "| Version | In repo | In database |"
  echo "| --- | --- | --- |"
  jq -r '.migrations[] | "| \(if .local != "" then .local else .remote end) | \(if .local != "" then "yes" else "no" end) | \(if .remote != "" then "yes" else "**no**" end) |"' "$json"
} >>"$GITHUB_STEP_SUMMARY"

echo "Migrations: $applied applied, $pending pending, $unknown only in the database, $out_of_order out of order"

problem=0
if [ "$unknown" -gt 0 ]; then
  echo "::error title=Unexpected migration history::The database has $unknown migration(s) that aren't in this repo (listed in the job summary). Nothing will be applied. Find out where they came from, and add them to supabase/migrations/ or repair the database's history, before deploying."
  problem=1
fi
if [ "$out_of_order" -gt 0 ]; then
  echo "::error title=Unexpected migration history::$out_of_order pending migration(s) are older than the newest migration already in the database. Nothing will be applied. Give them a newer timestamp, or apply them deliberately by hand."
  problem=1
fi
exit "$problem"
