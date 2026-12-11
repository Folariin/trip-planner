#!/usr/bin/env bash
# Static checks on the workflow files, so a later edit can't quietly undo the safeguards:
#   1. no job-level `env:` references a secret (secrets load per target, in guarded steps)
#   2. production secret/variable names appear only in steps guarded for production,
#      development names only in steps guarded for development
#   3. in db-migrate.yml, the dry run and apply steps come after "Migration status before"
#      and never run after a failed step (no always(), failure() or !cancelled())
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 - "$here/../../workflows" <<'PY'
import re, sys, pathlib

wf_dir = pathlib.Path(sys.argv[1])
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
    # 3. apply ordering in db-migrate.yml
    if path.name == "db-migrate.yml":
        named = list(steps(lines))
        order = [n for n, _ in named]
        try:
            before = order.index("Migration status before")
        except ValueError:
            report(False, "db-migrate.yml: has 'Migration status before'", "step missing"); continue
        for target in ("Dry run", "Apply migrations"):
            if target not in order:
                report(False, f"db-migrate.yml: has '{target}'", "step missing"); continue
            text = dict(named)[target]
            cond = re.search(r"if:\s*(.+)", text)
            cond = cond.group(1) if cond else ""
            report(order.index(target) > before, f"db-migrate.yml: '{target}' runs after the history check")
            report(not re.search(r"always\(\)|failure\(\)|cancelled\(\)", cond),
                   f"db-migrate.yml: '{target}' never runs after a failed history check", f"if: {cond}")

print(f"workflow-isolation: {passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
PY
