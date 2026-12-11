#!/usr/bin/env bash
# Compares the repo's migrations with the linked remote database's history.
# Needs the project linked first, and SUPABASE_ACCESS_TOKEN / SUPABASE_DB_PASSWORD in the environment.
# Writes applied / pending / unknown counts to $GITHUB_OUTPUT and a table to the job summary.
# Prints migration versions only, never connection details.
set -euo pipefail

json="$(mktemp)"
if ! supabase migration list --remote -o json >"$json"; then
  echo "::error title=Migration status::Couldn't read the remote migration history. Check the database password and that the project isn't paused."
  exit 1
fi
jq -e '.migrations | type == "array"' "$json" >/dev/null ||
  { echo "::error title=Migration status::Unexpected output from 'supabase migration list'."; exit 1; }

applied=$(jq '[.migrations[] | select(.local != "" and .remote != "")] | length' "$json")
pending=$(jq '[.migrations[] | select(.local != "" and .remote == "")] | length' "$json")
unknown=$(jq '[.migrations[] | select(.local == "" and .remote != "")] | length' "$json")

{
  echo "applied=$applied"
  echo "pending=$pending"
  echo "unknown=$unknown"
} >>"$GITHUB_OUTPUT"

{
  echo "#### Migrations: $applied applied, $pending pending, $unknown only in the database"
  echo
  echo "| Version | In repo | In database |"
  echo "| --- | --- | --- |"
  jq -r '.migrations[] | "| \(if .local != "" then .local else .remote end) | \(if .local != "" then "yes" else "no" end) | \(if .remote != "" then "yes" else "**no**" end) |"' "$json"
} >>"$GITHUB_STEP_SUMMARY"

echo "Migrations: $applied applied, $pending pending, $unknown only in the database"
if [ "$unknown" -gt 0 ]; then
  echo "::warning title=Migration status::The database has $unknown migration(s) that aren't in this repo. Don't push until that's understood."
fi
