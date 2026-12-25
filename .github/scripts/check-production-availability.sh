#!/usr/bin/env bash
set -euo pipefail

if [[ "${ALERT_DRILL:-false}" == true ]]; then
  echo '::error title=Production health alert drill::Intentional test failure. No production request was made.'
  exit 1
fi

base=https://trip-planner-seven-nu.vercel.app
# Never print upstream error bodies, response headers or connection diagnostics.
if ! code=$(curl --silent --max-time 15 --output /dev/null --write-out '%{http_code}' "$base/") ||
   [[ "$code" != 200 ]]; then
  echo '::error title=Production availability::The application did not return HTTP 200.'
  exit 1
fi

if ! result=$(curl --fail --silent --max-time 15 "$base/api/health") ||
   [[ "$result" != '{"status":"ok"}' ]]; then
  echo '::error title=Production database readiness::The application readiness probe did not succeed.'
  exit 1
fi

echo 'Production application and database readiness checks passed.'
