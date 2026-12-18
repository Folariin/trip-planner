# Hosted release runbook

## Configure before merging the release workflow

1. In GitHub, protect `main` from force pushes. Keep the existing required PR checks and enable GitHub Actions with access to the actions used in CI. The release workflow uses the built-in `GITHUB_TOKEN` with `contents: read` and `actions: read` to check out the commit, read main, and inspect the exact main-push run of `ci.yml`. No GitHub PAT is required.
2. In Settings → Environments, confirm the database and release settings below. Each Supabase token needs access to its own project, including its pooler and Auth configuration. Each database password must belong to that same project. Restrict `production-release` to `main`. The database environment policies must also permit the trusted same-repository PR and manual dry runs you use.
3. In Vercel, keep Git connected, the Production Branch set to `main`, and preview deployment enabled. In the project's Production domain settings disable **Auto-assign Custom Production Domains** before merging, so a Git-triggered build at cutover cannot take over the production domains. Keep Rolling Releases disabled for this pipeline. Disable any deploy hook or other automation that promotes directly to those domains. The checked-in `vercel.json` disables subsequent Git deployments of main. Restrict production promotion and rollback access to the release identity and designated operators. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)
4. Verify the Production and Preview environment variables in Vercel using the table below. Keep **Automatically expose System Environment Variables** on. Wait for any existing production deployment, promotion or migration run to finish before cutting over.
5. Run **Verify infrastructure** and a read-only database dry run for each environment. After review and merge, confirm the main push starts CI and the release workflow. Check that no direct Git deployment takes over the domains and that a branch PR still gets a preview. After promotion, confirm the Vercel deployment metadata has `releaseCommit` matching the GitHub SHA and smoke-test the live app.

| GitHub scope | Variables | Secrets |
| --- | --- | --- |
| Repository | `SUPABASE_PRODUCTION_PROJECT_REF` | None required |
| `development` | `SUPABASE_TARGET=development`, `SUPABASE_DEV_PROJECT_REF` | `SUPABASE_DEV_ACCESS_TOKEN`, `SUPABASE_DEV_DB_PASSWORD` |
| `production` | `SUPABASE_TARGET=production`, `SUPABASE_PROJECT_REF` | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` |
| `production-release` | `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | `VERCEL_TOKEN` scoped to the Vercel account or team with permission to deploy and promote this project |

The caller explicitly forwards repository-level secrets by target as a fallback. The reusable job binds the selected GitHub environment so credentials stored there take precedence. Keep database credentials in their respective environments for new setups. Run manual dry runs only from trusted code because the workflow connects using its target's database credentials.

| Vercel variables | Production | Preview and Development |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Production project URL | Development project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`) | Production public key | Development public key |
| `NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF` | Production ref | Same production ref for the environment guard |
| `NEXT_PUBLIC_VERCEL_ENV` | Set by Vercel to production | Set by Vercel for the target |

## Release and recovery

1. **Release main and migrate databases** waits for successful push CI for the current main commit. The shared queue covers both hosted targets and the app. A newer main commit invalidates an older queued release. A build that becomes stale finishes without production domains.
2. For a manual dry run, open that workflow in Actions, choose the target, and leave **dry_run** enabled. A development apply runs development only. A production apply from main goes through CI, both database stages, and app promotion.
   For a release that requires hosted development smoke tests, set the repository Actions variable `HOLD_AUTOMATIC_PRODUCTION=true` before merge. The main push still runs CI and applies development. It skips production and app promotion. After verifying development for that exact main commit, explicitly dispatch a production apply from main. Leave the hold set until that release completes, then remove it to restore automatic production releases. If any development smoke check fails, keep the hold and investigate.
3. If CI fails, fix it on main or rerun main CI for a transient failure. If a database stage fails, inspect the history and verification output with the read-only workflows first. Resolve connectivity or verification failures and rerun from current main. If a migration partially applied or history diverges, inspect the affected schema and prepare a reviewed corrective migration or history repair before retrying. Preserve applied versions. Never blindly replay or reset hosted history.
4. If the Vercel build or promotion fails, inspect its deployment and domain state first. A failed build leaves the previous deployment live. A timed-out promotion can continue on Vercel. The release workflow rejects a pending promotion before assigning domains again. Confirm its status has settled before taking recovery action. Fix configuration or code, then dispatch a fresh production run from current main with **dry_run** disabled. Both database stages recheck the already-applied history and verify again before another app release. Use a rollback only after verifying that the earlier app supports the database schema now deployed. [Vercel promotion and timeout behavior](https://vercel.com/docs/cli/promote)
