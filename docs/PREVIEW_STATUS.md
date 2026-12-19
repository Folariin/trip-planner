# Deployed capabilities and limits

This is the post-M4 baseline at main `d36938e56da22c8632290e57ad80f170e3dc4021`. Supabase is the default. Explicit demo mode (`NEXT_PUBLIC_DATA_SOURCE=demo`) uses sample data with a banner and saves nothing. See [architecture](ARCHITECTURE.md) for database and session safeguards.

| Area | Available with Supabase | Boundaries |
| --- | --- | --- |
| Identity | Anonymous sign-in on deliberate use, persistent display name, session refresh | No email linking or cross-device account recovery |
| Trips | Validated creation opens People; My Trips includes joined and left trips; active members edit details from People | Currency locks with estimates or financial history. Date changes preserve item dates. Direct trip deletion is disabled and its confirmation workflow remains deferred |
| Invitations | Active members copy/share the code; a valid bearer link exposes a narrow preview including active display names; join uses the original profile | Active organizers can confirm rotation in People. Old previews and fresh joins fail, while the original profile can recover a previously committed join |
| Joining and catch-up | A first-time or returning member opens Catch up for trips with items or expenses, otherwise Plan. Existing active members go to Plan. Catch up can be skipped and revisited | Preview shares are hypothetical until explicit enrollment. Custom splits are handled through authorized expense management |
| Plan | Create/edit/delete, status, day navigation, Unscheduled, creator and personal filters | Former members can read. Deleting an item keeps its linked costs as standalone expenses |
| Participation | Active self-service; creator or organizer management; Everyone, Selected and Nobody | Everyone follows active membership. Selected is explicit. Attendance never changes recorded shares |
| Overview | Dates, members, upcoming items, status counts, group and personal forecast, proposed estimate and recorded spending | Overview shows group recorded spending, your recorded shares, what you paid and your confirmed balance. Spending percentage remains deferred pending a denominator. |
| Expenses | Active linked/standalone creation; equal/custom splitting; revisioned edit/delete with receipts and subject-specific permissions | Active payer, recorder or organizer can correct. Payer changes and former-member deletions have additional restrictions. Former shares stay fixed on corrections. Metadata edits preserve exact recorded cents. Recorder-only corrections cannot remove participants or zero a positive share. New amount writes verify the displayed currency. |
| Enrollment and undo | Active self-enrollment into eligible equal expenses from Catch up; separate payer/organizer removal; relevant in-app notices | No automatic enrollment. Protected former shares and stale previews block eligible mutations. No external delivery |
| Balances and settlement | Integer-cent ledger including former members. Pending external payment recording, recipient confirmation, either party cancellation, and history | Only confirmed payments change balances; pending amounts reserve sender capacity. No money transfer |
| People and departure | Active members see the active/left roster, confirmed leave and organizer controls. Former members see only their departure summary and scoped finances. Rejoining restores ordinary active membership | The final active organizer cannot leave or demote. Rejoin never restores selected attendance or adds recorded shares |
| Activity and Realtime | Member-only historical feed with cursor pagination and shared trip invalidation | Former members receive only their own financial updates through the departure summary. Accessible absolute timestamps are UTC. Historical detail depends on the recorded payload |
| Recovery | Actor- and trip-bound exact retry for supported mutations, including expense, settlement, enrollment and membership | Closing the original tab, losing browser storage or losing identity can make recovery unavailable. Check recorded history before submitting again |

The [backlog audit](BACKLOG_AUDIT.md) records acceptance gaps and supporting tests. The [beta roadmap](BETA_READINESS.md) defines release gates, physical phone checks and real-trip validation.

See the [beta acceptance evidence and runbook](BETA_ACCEPTANCE.md) for the current verification gates.
