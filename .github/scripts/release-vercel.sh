#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
: "${VERCEL_ORG_ID:?Set VERCEL_ORG_ID in production-release}"
: "${VERCEL_PROJECT_ID:?Set VERCEL_PROJECT_ID in production-release}"
: "${VERCEL_TOKEN:?Set VERCEL_TOKEN in production-release}"

[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" && -z "$(git status --porcelain)" ]] || {
  echo '::error::The Vercel source must be the clean, verified checkout.'
  exit 1
}
bash "$here/check-release-commit.sh" verified

vercel=(npx --yes vercel@69.1.0)
# Build on Vercel with Production variables. Domain assignment is deferred
# until the build succeeds and the source commit is still current.
deployment=$("${vercel[@]}" deploy --prod --skip-domain --yes --token "$VERCEL_TOKEN" --meta "releaseCommit=$GITHUB_SHA")
if [[ ! "$deployment" =~ ^https://[a-zA-Z0-9-]+[.]vercel[.]app$ ]]; then
  echo '::error::Vercel did not return a deployment URL.'
  exit 1
fi
echo "Staged production deployment: $deployment"
# A canceled runner or timed-out promotion can leave server-side alias work.
# Check the project directly so an older pending job cannot race this one.
api="https://api.vercel.com/v9/projects/$VERCEL_PROJECT_ID"
if [[ "$VERCEL_ORG_ID" == team_* ]]; then api+="?teamId=$VERCEL_ORG_ID"; fi
project=$(curl --fail --silent --show-error --max-time 30 \
  --header "Authorization: Bearer $VERCEL_TOKEN" "$api")
if ! jq -e --arg id "$VERCEL_PROJECT_ID" '
  .id == $id and (.rollingRelease == null or .rollingRelease == false) and
    ((.lastAliasRequest.jobStatus // "none") | IN("none", "succeeded", "failed", "completed"))
' <<< "$project" >/dev/null; then
  echo '::error::Vercel has an unsettled promotion or unsupported project state. Inspect the project before retrying.'
  exit 1
fi
bash "$here/check-release-commit.sh" verified
"${vercel[@]}" promote "$deployment" --non-interactive --timeout=10m --token "$VERCEL_TOKEN"
