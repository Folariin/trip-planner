# Production operations

## Detection and alerts

The **Production health monitor** workflow checks the public homepage and
`/api/health` on main every 30 minutes and on manual dispatch. The health
endpoint returns only a readiness status. It uses the configured public
Supabase key to execute a constant, anonymous database RPC. A broken
configuration, database failure or timeout returns HTTP 503. Existing release
jobs continue to report migration history, infrastructure checks and promotion
failures. A passing probe does not certify that payment or mutation workflows
are healthy. There is no new hosted credential, external telemetry or paid
service.

The maintainer should enable GitHub Actions failure notifications in
[notification settings](https://github.com/settings/notifications) and monitor
failed release workflows as well as probe failures. After W2 is deployed, run
the production probe once with **alert_drill** off. Then dispatch it on main with
**alert_drill** on and confirm that the maintainer receives the intentionally
failed-run notification. The drill makes no production request. Probe output
contains a fixed category and no upstream response body, account identifier or
credential. Treat a missing drill notification as broken delivery.

Scheduled Actions can be delayed or disabled on inactive repositories. Confirm
the most recent scheduled run when checking the project, resume the schedule
if disabled, and run a manual probe when investigating. This is best-effort
monitoring with no paging SLA.

## Containment

For an active incident, keep both production approval gates intact. Set
`HOLD_AUTOMATIC_PRODUCTION=true` to pause automatic applies and promotions, and
check for any already-running release before approving further jobs.

If writes could cause harm, connect to the affected database as the operator.
Confirm the project reference in the Supabase dashboard. In SQL Editor run the
following as a standalone transaction. A lock timeout means containment has
not been established. Check active transactions before retrying.

```sql
begin;
set local lock_timeout = '10s';
update private.emergency_write_control set frozen = true where singleton
returning frozen;
commit;
```

Confirm the update returned one row and read back `frozen = true` in a fresh
session. A committed freeze waits for in-flight application writes to finish.
After activation, direct table changes, writes through RPCs, application
activity events and receipt mutations fail with HTTP 503 / SQLSTATE `PT503`.
Authorized reads, Realtime reconciliation reads, and exact retries that only
read an existing receipt remain available. Managed Supabase Auth session
operations and Storage are outside the freeze. Cascades that reach application
tables are guarded. This protects ordinary API roles, including service-role
writes. A database administrator can operate or alter the control and must be
treated as trusted. Do not approve schema changes or run maintenance against
the frozen database without investigating their effects first.

Keep transactions short. A freeze cannot recall an earlier committed write.
After recovery verification, use the same standalone SQL with `frozen = false`
and confirm that synthetic authorized writes resume. Changes to application
tables must preserve the freeze trigger. The database suite checks coverage.

## Backup schedule and recovery

- Take an encrypted manual logical backup before any production migration.
  While production has active testers, take one weekly and after material
  onboarding or data imports. Record snapshot time and archive hashes. Before
  an inactive period, take a final backup. Resume weekly capture before the
  next active period.
- Keep four weekly copies plus the latest pre-migration snapshot for 30 days.
  Store them outside the repository in encrypted, account-restricted storage.
  Keep a second encrypted copy on an owner-controlled independent device or
  drive when real users depend on the project. Retire expired archives and
  disposable database volumes using exact paths or IDs.
- Best-effort targets during active testing are an **RPO of seven days** and an
  **RTO of one business day** from operator availability. A missed backup or
  loss of the only copy means the RPO target is no longer met. The RTO is an
  operating target, not a measured hosted failover time.

Capture one read-only consistent snapshot using PostgreSQL tools compatible
with the hosted major version. Include application schema and data, receipt
tables, Auth records, Storage database metadata and migration history.
Capture role definitions and grants separately without role passwords.
Keep filenames, checksums and tool versions with the archive. Never put a
password or backup contents into repository files or Actions logs.

Recover into a new isolated Supabase database. Confirm the database listener
and API are localhost-only or disabled before loading data. Replay the known
migration baseline, restore the archived application, Auth identity and Storage
metadata rows, and compare the captured migration versions before restoring
exact history. Match source table counts and fingerprints, and check membership,
organizers, expense-share sums, settlement counterparties and receipt tables.
Verify RLS with separate test identities, then rehearse any pending migration.
Recover hosted service settings and test sign-in before switching application
traffic. Revoke temporary restore privileges and stop the isolated environment.

The [W1 recovery drill](https://github.com/Folariin/trip-planner/issues/155#issuecomment-8050705621)
already matched 26 datasets and passed 277 pgTAP assertions. The Free plan
procedure has no PITR. Archived role metadata is inventoried and managed role
definitions are supplied by Supabase. Production sessions are not replayed.
Managed Auth settings, provider credentials and service configuration require
separate reconstruction. Storage contained zero objects in the rehearsal.
Back up object bytes independently if Storage is used. Repeat a restore only
after material changes to the recovery path, storage footprint or schema
baseline warrant retesting.

## Verification and cleanup before closeout

1. Use a new synthetic trip with organizer, member, former member and outsider
   identities in independent sessions against production. Leave a member with
   recorded shares and representative settlement states. Check minimal
   departure access, their own historical obligations and counterparties,
   and authorized repayment, confirmation and cancellation. Verify denial of
   current roster, itinerary, invitation credentials, unrelated costs and
   activity in direct REST and the app. Repeat after disconnect, reload and a
   valid rejoin. Compare outcomes with the [privacy matrix](FORMER_MEMBER_PRIVACY.md).
2. Verify an active organizer remains, each expense's integer-cent shares sum
   to the expense, confirmed settlements alone change confirmed balances, and
   settlement and share participants are trip members. Check verified exact
   retries leave one mutation and one activity event.
3. In a protected operator session, inventory the two W1 smoke trip names
   `W1 release smoke 83685048` and `W1 release access smoke 83685048`, and the W2
   fixture IDs captured during testing. Cross-check trip IDs, creator IDs,
   synthetic profile provenance, membership, dates and any financial or
   invitation activity. Names alone never authorize deletion. Exclude any
   candidate with genuine member activity or ambiguous ownership. Back up
   before cleanup. After operator confirmation, delete only the reviewed
   synthetic trip IDs in one transaction and verify that the affected count
   equals the approved count before committing. Leave Auth users in place
   unless their identity and lack of references are separately verified.
   Application-level deletion remains disabled.
4. Test the alert delivery and local freeze lifecycle. Schedule a hosted freeze
   exercise only with operator approval and a defined window. Verify direct
   and RPC denial, authorized reads, safe deactivation and normal writes to
   the same synthetic fixture afterward.
5. Record sanitized evidence, confirm release gates and both migration histories,
   then retire the synthetic fixtures. Closeout remains pending until the
   hosted privacy matrix, alert delivery and cleanup are complete.

## Maintenance ownership and production hold

The repository owner is responsible for weekly manual backups during active use
and reviewing GitHub Actions alerts. Review a missed backup or failed alert as
an operational issue. Keep `HOLD_AUTOMATIC_PRODUCTION=true` until the owner
authorizes a change. A maintenance release still requires exact-main checks,
verified development, protected production migration approval, and separate
Vercel promotion approval. Release documentation can merge under the hold
without a production redeployment.

Use the [v1.0 release notes](RELEASE_NOTES_1.0.md) for the shipped baseline and
physical-device acceptance. Future work stays in the backlog. A live write
freeze is an incident response control and requires a separately approved
maintenance window for any rehearsal.
