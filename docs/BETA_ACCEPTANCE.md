# Private beta acceptance

PR V exercises a synthetic trip using three independent browser profiles. Run the **Beta browser acceptance** workflow against the candidate commit. It uses disposable Supabase and the production Next.js build. The Chromium lane also runs the existing browser suites for trip management, invitations, Money, settlements, Activity, catch-up and membership. The combined journey drives onboarding and recovery through the UI and uses browser-authenticated RPC calls for some intermediate mutations. The latter verify the server contract and cross-session rendering without testing every control.

## Evidence and release gates

| Area | What the automated check measures | Required before the pilot |
| --- | --- | --- |
| Trip and ledger | Browser onboarding, cross-session metadata and Activity refresh, grouped itinerary and estimate setup, participation, equal and custom expenses, correction, exact enrollment retry, payment confirmation and cancellation, handover, departure, rejoin, rotation, zero-sum ledger | Green browser workflow on the release candidate |
| Privacy | Former route after departure, reload, denied itinerary and Activity reads, preserved debt, revocation of the old link | Hosted development synthetic smoke passed. [Run 50443310025](https://github.com/Folariin/trip-planner/actions/runs/50443310025) |
| Mobile and accessibility | Chromium and WebKit at 320, 375, 390 and 430 CSS pixels. axe WCAG 2.2 AA subset and horizontal overflow scan. Findings are logged for triage | Complete the physical device and assistive technology passes below. Resolve blocking failures |
| Performance | Single-run navigation timings and authenticated-role SQL statement deltas on 3/8/15-member fixtures with 8/32/96 itinerary entries and 4/16/48 expenses, plus older Activity pages | Repeat on hosted development with comparable fixture sizes. Collect device/network context, refresh rates and latency distribution |
| Realtime | Two active profiles, an offline/online transition, new Activity after reconciliation, and departure from an already-open Plan | Verify background tabs, Auth refresh, reconnecting after departure, and rapid writes on physical devices |
| Mutation recovery | Targeted suites for the operation contracts, plus exact enrollment retry in the combined trip | Verify recovery with the same identity after reload and with a different identity after storage loss. Treat unresolved writes as pending |

For interpreting measurements, the elapsed time is browser wall time from navigation to the page landmark. The SQL delta is a local Postgres statement counter filtered to the authenticated role. It includes framework prefetch and any concurrent reads from other sessions, and it omits work attributable to other database roles. The samples are cold navigations of a warmed local app and database. Retain the raw run output alongside comparisons. Compare three same-environment repetitions before attributing a speedup to a code change. No performance tuning is bundled here.

Initial Chromium measurement in milliseconds / authenticated statements. My Trips grows from two visible trips to four as the fixtures are added. Collect repeated samples for #114 before considering query changes. [Raw browser run](https://github.com/Folariin/trip-planner/actions/runs/50443249755/job/155644311754)

| Route | Small | Medium | Large |
| --- | ---: | ---: | ---: |
| My Trips | 62 / 36 | 69 / 53 | 160 / 73 |
| Overview | 66 / 16 | 67 / 16 | 150 / 22 |
| Plan | 80 / 14 | 104 / 14 | 215 / 20 |
| Money | 70 / 18 | 86 / 18 | 201 / 26 |
| Activity | 59 / 16 | 64 / 14 | 136 / 38 |
| Older Activity | — | 295 / 32 | 102 / 24 |

The first Chromium scan showed zero horizontal overflow on the scanned pages. It identified generic avatar groups carrying unsupported labels, a mismatch between visible and announced expense edit labels, and duplicate split-toggle label content. PR V adjusts those labels while preserving the avatar and form layouts. The contrast review also identified the trip header focus ring matching its background. A contrasting ring is used on brand-colored surfaces.

The follow-up Chromium and WebKit scans reported zero axe violations and zero horizontal overflow across their scanned states. In Chromium, a connected observer dropped three consecutive Activity invalidation events and reconciled after 29,981 ms, with two membership-status requests including startup. This is a local fallback measurement. It does not establish production performance or WCAG conformance. [Browser evidence](https://github.com/Folariin/trip-planner/actions/runs/50443903982)

## Manual device checklist

Run on a physical iPhone with Safari and VoiceOver and a physical Android phone with Chrome and TalkBack. Record model, OS, browser, network, font scale, orientation, app commit and result. Use separate profiles for organizer and participant. Run synthetic fixtures with a long name, an unbroken destination, a custom split with a zero-cent share, a large currency amount and empty states.

Use the W3C criteria for reflow, text resizing, focus, contrast and target size when reviewing reported defects. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

- Navigate My Trips, creation, invite preview, Overview, Plan, People, Money, Activity, Catch up and the former-member summary by keyboard and by screen reader. Confirm visible focus, logical ordering, discernible control names and understandable landmarks.
- Open and dismiss name entry, trip and itinerary editing, leave and rotation confirmations, expense and payment dialogs. Confirm focus starts within a modal and returns to the triggering control. Check Escape without losing unsaved input unexpectedly.
- Read form hints, validation, loading, errors, success announcements and pending-request recovery. Confirm messages describe the result once, including on retries.
- Check 200% text zoom, narrow-screen reflow, large system text, reduced motion, portrait and landscape. Check text/control contrast and target sizes, including adjacent icon controls.
- Background one session and mutate in another. Reopen while online, then repeat after airplane mode, token refresh and a departure. Confirm the account sees current allowed data after recovery and no protected data after departure.
- Record an external payment, then confirm it with the recipient. Verify that Money identifies it as an off-app payment record, identifies both parties and shows pending separately from confirmed balances.
- Attach only synthetic trip screenshots and sanitized logs. Never include invite links, browser tokens or private financial details in reports.

## Mutation receipts and recovery

| Operation | Private receipt table | Scope to verify |
| --- | --- | --- |
| Trip creation | `trip_creation_requests` | Reuse original draft and request identity. Verify same-ID conflicting input fails |
| Invitation join and rotation | `invite_join_requests`, `invite_rotation_requests` | Recover previously committed results without reviving a rotated credential |
| Itinerary writes | `item_requests` | Retry across reload and intervening errors. Preserve stale-edit drafts |
| Expense create, edit and delete | `expense_requests` | Preserve financial changes and deleted-expense receipts across exact retries |
| Expense enrollment and removal | `expense_enrollment_requests` | Keep the submitted batch, revisions and share preview fixed through retries |
| Payment record, confirm and cancel | `settlement_requests` | Preserve pending reservations and confirmed balances under concurrent calls |
| Departure and role changes | `membership_requests` | Recover after the actor's membership changes while enforcing current data access |
| Trip details editing | `trip_edit_requests` | Preserve expected revision and currency under exact retries |

Receipt growth is proportional to successful distinct requests. Track row counts, bytes, age distribution and any parent-deletion behavior before choosing a retention window. #117 must specify the supported retry horizon, behavior for older request IDs and how those IDs are prevented from executing again. Keep automatic expiry disabled until that design has regression coverage.

Browser recovery state is scoped to the original actor and trip. Closing the tab, clearing browser data or switching device may lose draft/request IDs or the anonymous Auth identity. Reloading the same tab ordinarily preserves session storage. A new request ID is a new operation and can duplicate a logical operation whose result was unknown. Verify visible records with an authorized participant before starting over. Never share tokens or attempt recovery as another actor.

## Controlled pilot (#103)

1. Choose a small consenting group with an owner, a backup organizer, and a way to contact support. Explain browser-bound identities, devices and storage loss, invitation sharing and rotation, and the limits of financial recording. Keep links in the agreed group chat.
2. Rehearse with synthetic costs. Check each member's confirmed balance against a small independent ledger, including payment cancellation, departure and rejoin. Review access with an outsider and a departed participant. Complete device and privacy checks before recording real commitments.
3. Plan one low-risk trip. Record only externally completed payments. Keep an agreed independent record and reconcile daily. Ask participants where they got stuck, whether expected and recorded costs were distinguishable, and whether corrections or pending writes were clear.
4. Stop immediately on unauthorized access, incorrect accounting, an unrecoverable duplicate, or unexpected membership loss. Pause new writes. Keep sanitized timestamps and operation descriptions, rotate exposed links with an active organizer, and have the owner triage before resuming. For a failed deployment, use the documented development-first release recovery without bypassing database checks.

Success means participants finish the trip and reconcile exact cents, with the privacy, device and recovery gates evidenced on the current release. Do not recruit people or use real obligations during acceptance testing.

## Open decisions

- #14 remains open. Settlement suggestions are deterministic and conserve integer cents. The greedy algorithm does not guarantee a globally minimum number of transfers.
- #85 and #97 remain open where acceptance criteria require a budget denominator or spending percentage. A group forecast and a recorded total do not establish an agreed budget.
- Account recovery and portability, safe receipt retention, and broader scalability optimization remain launch work. For a controlled pilot, use informed consent, a backup organizer, independent financial records and explicit stop conditions. Hosted privacy, any blocking accessibility findings, failed financial checks and missing real-device verification are pilot gates.
