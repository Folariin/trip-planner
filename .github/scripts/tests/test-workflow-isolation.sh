#!/usr/bin/env bash
# Static checks on the workflow files, so a later edit can't quietly undo the safeguards:
#   1. no job-level `env:` references a secret (secrets load per target, in guarded steps)
#   2. production secret/variable names appear only in steps guarded for production,
#      development names only in steps guarded for development
#   3. the caller deploys each target in order and only releases after production verification
#   4. the built-in Vercel Git integration does not release main
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 - "$here/../../workflows" <<'PY'
import json, re, sys, pathlib

wf_dir = pathlib.Path(sys.argv[1]).resolve()
PROD = re.compile(r"(secrets|vars)\.SUPABASE_(ACCESS_TOKEN|DB_PASSWORD|PROJECT_REF)\b")
DEV = re.compile(r"(secrets|vars)\.SUPABASE_DEV_")
passed = failed = 0

def report(ok, name, detail=""):
    global passed, failed
    if ok:
        passed += 1; print(f"ok   - {name}")
    else:
        failed += 1; print(f"FAIL - {name}: {detail}")

def steps(lines):
    """Yield (name, text) for each step: blocks starting at '      - ' inside a job's steps."""
    cur, out = None, []
    for line in lines:
        if re.match(r"^      - ", line):
            if cur is not None: out.append(cur)
            cur = [line]
        elif cur is not None and (line.startswith("        ") or not line.strip()):
            cur.append(line)
        elif cur is not None:
            out.append(cur); cur = None
    if cur is not None: out.append(cur)
    for block in out:
        text = "\n".join(block)
        m = re.search(r"name:\s*(.+)", text)
        yield (m.group(1).strip() if m else block[0].strip()), text

for path in sorted(wf_dir.glob("*.yml")):
    lines = path.read_text().splitlines()
    if not any("supabase/setup-cli" in l for l in lines):
        continue
    # 1. job-level env blocks (4-space "env:") must not reference secrets
    job_env, in_env = [], False
    for line in lines:
        if re.match(r"^    env:\s*$", line): in_env = True; continue
        if in_env and re.match(r"^      \S", line): job_env.append(line); continue
        in_env = False
    leaks = [l.strip() for l in job_env if "secrets." in l]
    report(not leaks, f"{path.name}: no secrets at job level", "; ".join(leaks))
    # 2. guarded references
    for name, text in steps(lines):
        if PROD.search(text):
            report("if: env.TARGET_ENV == 'production'" in text, f"{path.name}: '{name}' uses production names only for production",
                   "step references production secrets/vars without `if: env.TARGET_ENV == 'production'`")
        if DEV.search(text):
            report("if: env.TARGET_ENV == 'development'" in text, f"{path.name}: '{name}' uses development names only for development",
                   "step references development secrets/vars without `if: env.TARGET_ENV == 'development'`")
# The reusable workflow owns the database steps. The caller owns sequencing and credentials.
caller = (wf_dir / "db-migrate.yml").read_text()
target = (wf_dir / "db-target.yml").read_text()
jobs = dict(re.findall(r"^  ([\w-]+):\n((?:^(?:    .*|\s*)\n)*)", caller.split("jobs:\n", 1)[1], re.M))
gate, development, production, release, dry_run = (jobs.get(name, "") for name in ("ci-gate", "development", "production", "release", "dry-run"))
report("needs: ci-gate" in development and "check-release-commit.sh wait-ci" in gate
       and "actions: read" in caller and "environment: development" in development and "dry_run: false" in development, "successful exact main CI is required before development")
report("needs: development" in production and "environment: production" in production and "dry_run: false" in production,
       "production applies only after development succeeds")
report("needs: production" in release and "environment: production-release" in release,
       "production app release follows production verification and depends on the successful production apply")
report("(github.event_name == 'push' && vars.HOLD_AUTOMATIC_PRODUCTION != 'true')" in production
       and "HOLD_AUTOMATIC_PRODUCTION" not in development
       and "github.event_name == 'workflow_dispatch' && !inputs.dry_run && inputs.environment == 'production'" in production,
       "a release hold blocks automatic production while preserving development and explicit production dispatch")
report(all("pull_request" not in job and not re.search(r"always\(\)|failure\(\)|!cancelled\(\)", job)
           for job in (development, production, release)),
       "write and release jobs never override successful dependency requirements or run on PRs")
verify = (wf_dir / "verify-infra.yml").read_text()
browser = (wf_dir / "beta-browser.yml").read_text()
ci = (wf_dir / "ci.yml").read_text()
report(all("pull_request" not in workflow and "pull_request_target" not in workflow
           for workflow in (caller, target, verify)),
       "neither same-repository nor fork pull requests run hosted jobs")
report("workflow_dispatch" in dry_run and "inputs.dry_run" in dry_run and "inputs.environment" in dry_run
       and "github.ref == 'refs/heads/main'" in dry_run,
       "manual dry runs on main target only the selected database")
def forwarded(job):
    return dict(re.findall(r"^      (SUPABASE_\w+): \$\{\{ (.+) \}\}$", job, re.M))

dev_names = ("SUPABASE_DEV_ACCESS_TOKEN", "SUPABASE_DEV_DB_PASSWORD")
prod_names = ("SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD")
report("environment: ${{ inputs.environment }}" in target
       and "environment: ${{ inputs.environment }}" in verify
       and all("secrets: inherit" not in workflow for workflow in (caller, target, verify)),
       "hosted jobs name their protected environments and never inherit all secrets")
report(forwarded(development) == {name: f"secrets.{name}" for name in dev_names}
       and forwarded(production) == {name: f"secrets.{name}" for name in prod_names}
       and forwarded(dry_run) == {
           name: f"inputs.environment == '{env}' && secrets.{name} || ''"
           for env, names in (("development", dev_names), ("production", prod_names)) for name in names
       }
       and all(f"      {name}:\n        required: false" in target for name in (*dev_names, *prod_names)),
       "trusted callers map only the names required to resolve each environment's secrets")
report("github.ref == 'refs/heads/main'" in target and "github.ref == 'refs/heads/main'" in verify
       and "github.event_name == 'workflow_dispatch'" in verify,
       "hosted verification and reusable database jobs reject untrusted refs")
report("supabase start" in (wf_dir.parent / "scripts" / "start-verified-local-db.sh").read_text()
       and "start-verified-local-db.sh" in ci and "supabase start" in browser
       and all("pull_request:" in workflow
           and "secrets." not in workflow and "environment:" not in workflow for workflow in (ci, browser)),
       "both PR origins use disposable stacks without environment credentials")
report("push:\n    branches: [main]" in browser and "engine: [chromium, webkit]" in browser,
       "both browser engines run on the exact main push candidate")
report("hosted-database-deployment" in caller and "queue: max" in caller and "cancel-in-progress: false" in caller
       and caller.index("\nconcurrency:") < caller.index("\njobs:"),
       "one workflow-level write queue covers both databases and app release")
report("Check history, apply or dry run, and verify" in target and "bash .github/scripts/deploy-migrations.sh" in target
       and target.index("Require trusted main for hosted database access") < target.index("Link project"),
       "reusable job guards the write ref and calls the verified deployment sequence")
report("ref: ${{ github.sha }}" in release and "release-vercel.sh" in release
       and "check-release-commit.sh current" in target
       and target.index("check-release-commit.sh current") < target.index("bash .github/scripts/deploy-migrations.sh"),
       "database writes and Vercel release verify the current commit")
config = json.loads((wf_dir.parent.parent / "vercel.json").read_text())
report(config["git"]["deploymentEnabled"] == {"main": False}, "Vercel direct main deploys are off and PR previews remain on")

print(f"workflow-isolation: {passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
PY
