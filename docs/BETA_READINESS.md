# Beta readiness

## Baseline

Main at `d36938e56da22c8632290e57ad80f170e3dc4021` delivers the core shared-trip lifecycle through M4. A group can create a trip, share a bearer invitation, build an itinerary, choose attendance, compare forecasts and recorded costs, correct equal and custom expenses, settle through records of external payments, and use catch-up, guarded enrollment/undo, organizer handover, departure and rejoin. Activity provides bounded historical reads with live refresh. A former member keeps financial history and eligible settlement actions. See [deployed capabilities and limits](PREVIEW_STATUS.md) and the [complete issue audit](BACKLOG_AUDIT.md).

## Release gates

**Before controlled private beta**

- Close the direct currency-change boundary before inviting real groups. An active member can currently update the currency column through the API. Changing it after costs are recorded would relabel cents in the ledger. Decide the exact treatment of estimates, existing expenses and payment history, then enforce it transactionally with tests against direct API attempts and concurrent expense creation.
- Decide whether to restrict direct organizer trip deletion until a guarded product flow exists. The current API grant and RLS permit organizer deletion without the product confirmation planned in #84/#92. For beta, require either a guarded workflow or confirmed removal of direct deletion access.
- Preserve per-person cents on nonfinancial edits. Confirm the discrepancy with an odd-cent expense after enrollment/removal, correct it in T, and verify that pending and confirmed payments are unchanged. Finish the cost-label and Overview decisions in #82/#85/#97.
- Ship and verify organizer invite rotation before sharing beyond trusted participants. Run the retired-link test against both preview and join, including a legacy link and a request in flight during rotation. Agree on former-member visibility of events created after departure before opening a beta with real financial data.
- Complete U's full browser journey, accessibility and representative phone checks. Explicitly explain the anonymous-account and uncertain-request limitations, use a designated backup organizer, share a support contact and confirm users understand how to check recorded history before retrying with a fresh request ID.

**Before public launch**

- Deliver account portability and recovery through verified identity linking (#31/#71). Test maintaining the same profile, trip access and financial history on a second device, cancellation and account loss. Confirm abuse controls for anonymous sign-ins and invitation endpoints, with rate-limit and recovery paths.
- Verify invite revocation, former-member visibility and destructive-action boundaries with real hosted read/authorization checks and an agreed privacy policy. Establish user-facing data removal, incident escalation, basic operational monitoring and recovery ownership. Review main ruleset bypasses and whether a human approval should be mandatory.
- Complete the controlled beta, triage all findings, and rerun release gates with representative ledger histories. Require clean exact-commit CI and a successful sequenced development/production verification before application promotion. Verify Realtime in the hosted development and production environments after release with authorized independent sessions and outsider isolation.

## Technical debt and proposed tracking

These changes are proposed for review. Update existing issues when their scope fits.

| Finding | Severity and evidence | Proposed follow-up |
| --- | --- | --- |
| Metadata-only expense edits can redistribute remainder cents | **Financial correctness.** Enrollment prioritizes previous larger shares; general equal-split correction recalculates in membership join order. After late or returning enrollment, a title-only save can change who owns remainder cents even with identical amount and participant set. See `20261214000000_manage_expenses.sql`, `20261218000000_expense_enrollment.sql` and `expense-management.test.ts`. | New T issue. Preserve the exact allocation on metadata-only edits, test one-cent and uneven splits after enrollment/removal, and keep revision and receipts correct. |
| Recorder versus payer/organizer enrollment removal | **Authorization/product clarity.** Active recorder can make general eligible expense corrections. Dedicated equal-split removal and notice undo are payer/organizer-only. The two paths have distinct permissions. | New T issue. Decide whether a recorder may remove an unchanged expense's participant through general correction; test both paths and align copy with the decision. Preserve locked former shares. |
| Former members see future activity | **Privacy decision.** Activity uses lifetime membership RLS and initially collects no departure cutoff. Former members can read events added after they leave. Historical finance access and settlement updates are independently needed. | New pre-beta privacy issue. Define what should remain visible, including future settlement events affecting the former member and financial history. Test REST, feed and Realtime with a former member and outsider. |
| Local display time in Activity | **Usability.** Relative time is shown with an accessible absolute UTC timestamp in `tripActivity.ts`. | New U issue. Consider local absolute display with an explicit zone and a consistent server/client policy. Test DST, offsets and accessible content. Leave keyset ordering unchanged. |
| Five-tab mobile navigation readability | **Usability/accessibility.** Mobile Chromium confirms reachability, but wrapping, zoom, longer labels, safe areas and touch targets need device checks. | Expand #73/#100. Check narrow widths, Dynamic Type/text size, screen readers and landscape before changing layout. |
| Structured activity payloads | **Maintainability.** Most events carry action and plain-text summary; status and role labels currently parse known text. Share events carry structured snapshots. Old events lack sometimes-needed fields. | New follow-up. Define versioned payloads and a privacy-reviewed schema for new producers, keep old fallbacks, and avoid reconstructing missing history. |
| Redundant trip creation lookup in Activity | **Optional optimization.** `activity-reads.ts` reads trip origin and probes for a real creation row on each page while the route already reads trip metadata. | New follow-up. Measure first; consider reusing an authorized request-local read or consolidating the bounded probe. Verify historical ordering, page caps and no duplicate origin. |
| Legacy RPC cleanup | **Maintenance and security hygiene.** Old money/settlement, enrollment and membership RPCs exist in migrations but are revoked for API callers. Their presence requires ongoing grant regression tests. | New issue. Inventory dependencies and rollback compatibility; remove only known-unused functions in a new migration. Keep grants closed and history intact. |
| Receipt retention | **Reliability and capacity.** All receipt writers depend on durable exact-retry deduplication. Closing a tab can lose a recovery ID independently of database retention. | Expand #117. Include itinerary, expense, settlement, enrollment, membership and invite join, and evaluate trip-create receipts. Require expiry rejection or durable deduplication, concurrent cleanup tests and clear user-facing uncertainty states. |
| My Trips per-trip ledger reads | **Measured optimization.** Collection pagination and concurrency four preserve completeness, but ledger fan-out grows with history. | Continue #114. Benchmark queries and latency; any snapshot model must prove authorization and parity for former members, large histories and pending/confirmed payments. |
| Realtime reconciliation polling | **Measured optimization.** Visible, online sessions retain a 30-second refresh even when connected. It closes missed invalidation and unlogged write gaps. | Continue #121. Measure refresh/read load and staleness; keep fallback until coverage and reconnect testing support a change. |
| Direct writes to trip metadata and deletion | **Release and integrity boundary.** Existing RLS allows active field edits and organizer delete; guarded UI and ledger/cascade confirmations are absent. | Extend #83/#91 and #84/#92. Address direct grants and concurrency before relying on UI restrictions. |

## Proposed PR sequence

1. **Q — Backlog and docs.** Review the [issue reconciliation](BACKLOG_AUDIT.md) before editing any issues.
2. **R — Trip details editing.** Prioritize the direct currency guard and audit deletion grants. Confirm what happens to dated itinerary items outside edited trip dates. Preserve the stored dates unless product explicitly approves another policy, and show moved/out-of-range items clearly. Record metadata edits for Realtime and Activity.
3. **S — Invite rotation.** Active-organizer management, clear sharing privacy, retired-link rejection and race testing. Keep it ahead of any external invitations. Settle the former-member visibility decision before invite distribution; implement a visibility change in its own PR if needed.
4. **T — Financial correctness and cost presentation.** Preserve metadata-only shares, decide recorder removal policy, show original vs. recorded values and settle the Overview metric and link semantics. Use shared cent math. Escalate a reproducible financial defect ahead of S if any cohort is already recording real payments.
5. **U — End-to-end reliability, accessibility and performance.** Run portable automated browser tests in CI and verify actual devices. Capture baselines and recovery evidence before optimizing reads or polling.
6. **Controlled private beta.** Run consented small groups, with a known organizer/support contact and daily triage. Treat financial discrepancies, unauthorized reads/writes, unrecoverable duplicate mutations or lost membership access as stop conditions.
7. **Public launch preparation.** Complete account portability, operational/privacy ownership and beta exit review. Schedule guarded trip deletion if still deferred after revoking the direct path.

Keep voting, tasks, imported booking previews, capacity warnings, currency conversion, maps, offline PWA, receipt attachments, and push/email notifications in the post-beta backlog. External payment processing stays outside product scope.

## Test and release acceptance

- Every release candidate passes lint, typecheck, build, unit, integration, pgTAP, generated type drift and workflow checks. New migrations rehearse upgrade from the deployed baseline and use hosted dry runs before merge. The exact candidate is checked in CI, then the release pipeline verifies development first, production second, and promotes the app last.
- Make the browser gate exercise create → invite → plan → forecast → linked and standalone expenses → late join and undo → leave/rejoin → external payment and confirmation → Activity. Use separate organizer, member and late-joiner contexts. Assert exact cents and authorized state, including unknown outcomes, stale writes, navigation after reconnect and no duplicate events.
- Keep a permission matrix for anonymous visitors, outsiders, active members/organizers and former members. Include retired bearer codes, ledger data, direct RPC/table access, role changes and activity records. Verify demo mode and project isolation.
- Publish a release evidence packet with the commit, test counts, CI links, migration status, device/browser versions, known issues, rollback constraints and accountable sign-off. For a failure, follow [the release runbook](RELEASE.md).

## Real devices and real trips

- Use current iOS Safari and Android Chrome on physical phones, including a narrow viewport and a mid-range Android on mobile data. Test opening an invite from a messaging app, screen rotation, background/resume, interrupted requests, keyboard overlap, large text, VoiceOver/TalkBack, focus and contrast. Use desktop keyboard checks as well.
- Record cold and warm navigation time, request count and refresh traffic for small and large trip histories. Compare mobile data and Wi‑Fi. Define acceptable thresholds with a measured baseline before removing the reconciliation fallback.
- Begin with a synthetic rehearsal, then invite a small consented group to plan a real trip from first invite through settlement. Include a late joiner, an organizer handover, a member leaving with an outstanding share and a recorded correction. Compare the app's totals and settlement history to a hand-checked ledger. Use minimal data in support notes.
- Review feedback after planning, during the trip and after settling. Log issues without invite codes, private trip contents or unnecessary identities. Exit beta only with the ledger reconciled, no unresolved stop condition and agreement on the next release.
