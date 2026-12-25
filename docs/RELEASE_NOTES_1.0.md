# Trip Planner v1.0 release notes

Trip Planner gives a group one place to plan a trip, record shared expenses and
keep track of repayments. v1.0 is the final planned feature release. Maintenance
focuses on security, correctness, availability and recovery.

## What's included

- Shared plans with booked, planned and proposed activities, estimated budgets
  and individual participation.
- Invitation links with organizer-controlled rotation, trip editing, multiple
  organizers and an activity history.
- Equal and custom expense splitting, guarded corrections and deletion, exact
  integer-cent shares, balances and deterministic settle-up suggestions.
- Pending, confirmed and cancelled payment records. People settle outside the app.
- Catch-up for new members, explicit enrollment in eligible existing costs,
  payer notices and guarded undo.
- Leaving and rejoining without resetting financial history. Former members see
  their own financial obligations and eligible repayment actions.
- Realtime updates, production readiness monitoring, and operator-controlled
  emergency write containment.

## Production evidence

The v1.0 application baseline is commit
`83be175dcaf55b45ca1b05338bc606b17e9721d1`. Production and development each
reached 21 applied migrations with zero pending and no history drift. CI passed
265 unit tests, 92 integration tests and 292 pgTAP assertions, plus Chromium,
WebKit, lint, types, build and workflow checks. On production, the readiness
monitor passed and the owner confirmed receipt of the sanitized failure drill.
Independent browser sessions verified departure privacy, rejoining and
reconciliation of balances to the exact recorded cents.

[Production release](https://github.com/Folariin/trip-planner/actions/runs/51844089425) ·
[CI](https://github.com/Folariin/trip-planner/actions/runs/51842390980) ·
[Browser acceptance](https://github.com/Folariin/trip-planner/actions/runs/51842391007) ·
[Hosted privacy evidence](https://github.com/Folariin/trip-planner/issues/136#issuecomment-8076005397)

## Known limitations

- Browser-bound accounts are convenient for joining. Clearing site data or
  moving devices can lose access. Account portability and recovery are deferred.
- Current invite links are bearer credentials. Rotation revokes the link, while
  retaining existing members. Organizer-controlled removal remains deferred.
- Uncertain writes can be retried safely with their original request IDs where
  recovery is supported. Closing a tab or losing its storage can remove the
  recovery entry. A new request ID can create a second logical expense.
- Trip deletion is unavailable to API clients and in the app. Backup and
  managed-service recovery are manual. The Free plan procedure has no
  point-in-time restore and operations have no paging SLA.
- Realtime has a reconciliation fallback. The product uses one currency per
  trip and records payments made externally. Settle-up suggestions are
  deterministic and do not guarantee the fewest transfers.
- The application enforces frame denial, MIME-sniffing protection and invitation referrer privacy. A full Content Security Policy is deferred.
- The deferred feature list and longer-term security and reliability work remain
  in the [backlog](https://github.com/Folariin/trip-planner/issues). See the
  [privacy matrix](FORMER_MEMBER_PRIVACY.md) and [operations runbook](OPERATIONS.md).

## Physical-device acceptance

Use one iPhone running Safari and one Android device running Chrome where
available. Start in independent browser profiles. Use a labeled synthetic trip
and no personal or real financial details. Record browser and OS versions,
pass or fail, and screenshots of any failure without including invite links or
private data.

- [ ] Open the production app on both devices. Verify readable text, tap targets,
  keyboard behavior, no horizontal overflow, and usable navigation in portrait.
- [ ] Create a dated trip on device A. Share the invitation and join on device B
  with its own display name. Verify both see the same Plan and People roster.
- [ ] Add a planned item and change participation from the other device. Verify
  both views converge after briefly going offline and coming back online.
- [ ] Record a small CAD expense with uneven cents. Check the exact split and the
  balances on both devices. Record a partial repayment and confirm it on the
  recipient device. Check pending and confirmed amounts separately.
- [ ] Leave from device B while it owes or is owed money. Reopen an old Plan URL
  and reload. Verify only the departure summary and related financial records
  appear. Rejoin by valid invitation and verify ordinary member access resumes.
- [ ] Reopen My Trips on both devices to check returning access. Record the
  fixture trip ID privately for later cleanup approval.

Before publishing the v1.0 release, attach the completed device checklist and
capture portfolio screenshots from demo data or a labeled synthetic fixture.
Include the app link, this release note and the known limitations. Use the
existing operational runbook for incidents and future maintenance releases.
