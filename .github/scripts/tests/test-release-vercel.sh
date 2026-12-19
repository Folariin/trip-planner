#!/usr/bin/env bash
set -euo pipefail

scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git -c user.name=Test -c user.email=test@example.invalid commit -q --allow-empty -m fixture
mkdir bin
export PATH="$tmp/bin:$PATH" GITHUB_SHA GITHUB_REF=refs/heads/main GITHUB_REPOSITORY=fixture/repo
GITHUB_SHA=$(git rev-parse HEAD)
export VERCEL_ORG_ID=fixture VERCEL_PROJECT_ID=fixture VERCEL_TOKEN=fixture HISTORY="$tmp/history" MAIN_FILE="$tmp/main"
printf 'bin/\nhistory\nmain\n' > .git/info/exclude

cat > bin/gh <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$2" in
  repos/fixture/repo/git/ref/heads/main) cat "$MAIN_FILE" ;;
  "repos/fixture/repo/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=$GITHUB_SHA&per_page=1")
    [[ "$4" == *"$GITHUB_SHA"* && "$4" == *head_branch* && "$4" == *status* ]]
    echo "$CI_RESULT"
    ;;
  "repos/fixture/repo/actions/workflows/beta-browser.yml/runs?event=push&branch=main&head_sha=$GITHUB_SHA&per_page=1")
    [[ "$4" == *"$GITHUB_SHA"* && "$4" == *head_branch* && "$4" == *status* ]]
    echo "$BROWSER_RESULT"
    ;;
  *) exit 4 ;;
esac
MOCK

cat > bin/npx <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1 $2" == '--yes vercel@69.1.0' ]]
echo "$3" >> "$HISTORY"
case "$3" in
  deploy)
    [[ "$4 $5" == '--prod --skip-domain' ]]
    [[ "$*" == *"releaseCommit=$GITHUB_SHA"* ]]
    if [[ "$SCENARIO" == failed-build ]]; then exit 1; fi
    if [[ "$SCENARIO" == new-commit ]]; then printf '%040d\n' 0 > "$MAIN_FILE"; fi
    echo https://fixture-build.vercel.app
    ;;
  promote)
    [[ "$4" == https://fixture-build.vercel.app ]]
    ;;
  *) exit 4 ;;
esac
MOCK
cat > bin/curl <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$SCENARIO" == pending-promotion ]]; then
  echo '{"id":"fixture","lastAliasRequest":{"jobStatus":"pending"}}'
else
  echo '{"id":"fixture","lastAliasRequest":{"jobStatus":"succeeded"}}'
fi
MOCK
chmod +x bin/gh bin/npx bin/curl

check() {
  export SCENARIO="$1" CI_RESULT="$2"
  export BROWSER_RESULT="${5:-success}"
  local expected_status="$3" expected_history="$4" status=0
  printf '%s\n' "$GITHUB_SHA" > "$MAIN_FILE"
  : > "$HISTORY"
  if [[ "$SCENARIO" == stale ]]; then printf '%040d\n' 0 > "$MAIN_FILE"; fi
  bash "$scripts/release-vercel.sh" || status=$?
  [[ "$status" == "$expected_status" && "$(cat "$HISTORY")" == "$expected_history" ]]
  echo "ok - release scenario $SCENARIO"
}

check success success 0 $'deploy\npromote'
check failed-ci failure 1 ''
check missing-ci waiting 1 ''
check failed-browser success 1 '' failure
check missing-browser success 1 '' waiting
check stale success 1 ''
check failed-build success 1 deploy
check new-commit success 1 deploy
check pending-promotion success 1 deploy

export CI_RESULT=success BROWSER_RESULT=success
printf '%s\n' "$GITHUB_SHA" > "$MAIN_FILE"
bash "$scripts/check-release-commit.sh" wait-ci
if GITHUB_REF=refs/heads/topic bash "$scripts/check-release-commit.sh" wait-ci; then exit 1; fi
