#!/usr/bin/env bash
set -euo pipefail

if [[ "${GITHUB_REF:-}" != refs/heads/main || ! "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
  echo '::error::Hosted release requires a full commit SHA on main.'
  exit 1
fi

require_current() {
  local main_sha
  main_sha=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha')
  if [[ "$main_sha" != "$GITHUB_SHA" ]]; then
    echo "::error::Release commit is no longer the tip of main. Use the release run for current main."
    return 1
  fi
}

check_ci() {
  # Query the specific workflow on main push, with the exact commit. PR checks
  # use a different event and can validate a different merge result.
  gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$1/runs?event=push&branch=main&head_sha=$GITHUB_SHA&per_page=1" \
    --jq ".workflow_runs[0] | if .head_sha != \"$GITHUB_SHA\" or .event != \"push\" or .head_branch != \"main\" then \"waiting\" elif .status == \"completed\" then .conclusion else \"waiting\" end"
}

case "${1:-}" in
  current) require_current ;;
  wait-ci|verified)
    for ((attempt = 0; attempt < 110; attempt++)); do
      require_current
      ready=true
      for workflow in ci.yml beta-browser.yml; do
        conclusion=$(check_ci "$workflow")
        case "$conclusion" in
          success) ;;
          waiting) ready=false ;;
          *)
            echo "::error::$workflow for $GITHUB_SHA did not pass ($conclusion)."
            exit 1
            ;;
        esac
      done
      if [[ "$ready" == true ]]; then exit 0; fi
      if [[ "$1" == verified ]]; then break; fi
      sleep 15
    done
    echo "::error::Exact main push CI and browser acceptance are required for $GITHUB_SHA."
    exit 1
    ;;
  *) echo '::error::Invalid release check mode.'; exit 1 ;;
esac
