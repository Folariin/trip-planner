#!/usr/bin/env bash
# Runs every workflow-script test. Used by CI ("Workflows and scripts").
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
status=0
for t in "$here"/test-*.sh; do
  echo "== $(basename "$t")"
  bash "$t" || status=1
done
exit "$status"
