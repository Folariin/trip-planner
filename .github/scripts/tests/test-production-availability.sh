#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PATH="$work:$PATH"
cat > "$work/curl" <<'CURL'
#!/usr/bin/env bash
case "${!#}" in
  */api/health)
    printf '%s' "${HEALTH_BODY:-}"
    exit "${HEALTH_EXIT:-0}"
    ;;
  */) printf '%s' "${APP_STATUS:-200}" ;;
  *) exit 99 ;;
esac
CURL
chmod +x "$work/curl"

script="$here/../check-production-availability.sh"
HEALTH_BODY='{"status":"ok"}' bash "$script" | grep -q 'checks passed'
if APP_STATUS=500 bash "$script" > "$work/result"; then exit 1; fi
grep -q 'Production availability' "$work/result"
if HEALTH_BODY='sensitive upstream body' bash "$script" > "$work/result"; then exit 1; fi
grep -q 'database readiness' "$work/result"
if grep -q 'sensitive upstream body' "$work/result"; then exit 1; fi
if HEALTH_EXIT=28 bash "$script" > "$work/result"; then exit 1; fi
grep -q 'database readiness' "$work/result"
if ALERT_DRILL=true APP_STATUS=500 bash "$script" > "$work/result"; then exit 1; fi
grep -q 'No production request was made' "$work/result"
