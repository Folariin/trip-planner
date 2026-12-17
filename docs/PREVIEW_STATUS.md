# What's real and what isn't

The app has two data sources (see [ARCHITECTURE.md](ARCHITECTURE.md#data-source-and-demo-mode)):
- **Supabase** (the default). Save your name and create a trip. My trips lists real memberships, including trips you left. People, Plan, Money, and Overview display real trip data. Active members can manage itinerary participation, and Overview shows group and personal forecasts. Active members can copy an invite link. Anyone with the link can preview the trip, and joining or rejoining opens Plan. Unfinished trip actions remain gated.
- **Demo** (`NEXT_PUBLIC_DATA_SOURCE=demo` only). Sample trips from `src/lib/api/sample-data.ts`, with a banner. Saves nothing.

This page lists every MVP interface and its status, so nothing stubbed is mistaken for finished.

**Legend:** ✅ works · 🟡 demo mode only · ⬜ not built yet


## How a stubbed write behaves

Every write in `src/lib/api/index.ts` except `saveMyName`, `createTrip`, `joinTrip`, `writeItem`, and `setParticipation` returns `{ ok: false, error: { code: "not_implemented" } }`. Screens run writes through `useMutation()`, which:

1. ignores repeat taps while a write is in flight
2. on a known failure, shows the message ("Saving a cost isn't connected yet. This is a preview.") and changes nothing on screen
3. if the request itself fails (network, timeout), the outcome is unknown, so it says "We couldn't tell if that went through" and refreshes the screen
4. on success, shows the message, navigates and refreshes data as defined in `src/lib/api/effects.ts`

The success effects are unit-tested. In Supabase mode, creating a trip opens People so you can see your organizer role.

## Data reads

Supabase serves a limited public preview for a valid invitation code. Demo mode continues to use sample data.

| Read | Database source | Demo mode | Supabase mode |
| --- | --- | --- | --- |
| `getCurrentUser()` | Supabase Auth + `profiles` | sample user Kim | ✅ null for a visitor |
| `listMyTrips()` | `trips` + `trip_members` + balances | sample trips | ✅ |
| `getTrip()` | `trips` + `trip_members` + `profiles` | sample trips | ✅ |
| `getTripPreview()` | `get_trip_preview()` | invite codes `lisbon-demo`, `banff-demo` | ✅ public, limited fields |
| `getInviteCode()` | `get_trip_invite_code()` | sample codes | ✅ active-member RPC |
| `getInviteMembership()` | `get_invite_membership()` | — | ✅ caller’s active or left membership |
| `listItems()` | `items` + `item_participants` | sample data | ✅ read-only |
| `listExpenses()` | `expenses` + `expense_shares` | sample data | ✅ read-only |
| `listSettlements()` | `settlements` | sample data | ✅ read-only |
| Live updates | Trip-scoped activity inserts + server refresh | — | Verified locally in PR H for itinerary, participation and membership changes |
| Activity feed | `activity` | — | ⬜ not built (US-18) |

## Identity (PR C)

| Piece | Status |
| --- | --- |
| No account from just visiting (or from link previews) | ✅ integration-tested |
| Anonymous sign-in at the first intentional action (saving your name from home or during trip creation) | ✅ |
| Your name: asked once, saved in `profiles`, changeable (tap your avatar) | ✅ |
| Reload or reopen: still you while the session is valid; expired sessions are refreshed | ✅ integration-tested |
| One account per device, even with double taps, overlapping actions or two tabs | ✅ unit- and integration-tested with simulated tabs; no real-browser test yet. Without Web Locks, cross-tab is best effort |
| Can't check the session (Auth unreachable, an unrecognised error): fails closed, never "signed out" and never a second account | ✅ unit- and integration-tested |
| Revoked sessions: end at the next refresh (up to the JWT expiry, 1 hour by default), not instantly | ✅ integration-tested; documented |
| Names: same whitespace and length rules in the app and the database | ✅ unit-, pgTAP- and integration-tested |
| Only you can create or rename your profile; strangers can't read it | ✅ pgTAP-tested, and through the API |
| Keeping your account on a new device (link an email, US-06) | ⬜ not built (#71) |

## Foundations (PR B)

| Piece | Status |
| --- | --- |
| Typed browser and server clients (`src/lib/supabase/`) | ✅ |
| Session refresh in `src/proxy.ts`, with no-store headers | ✅ integration-tested against local Auth |
| Generated database types and the CI drift check | ✅ |
| Explicit API grants, identical in every project | ✅ pgTAP-tested, and through the API |
| RLS helpers in a private schema, not callable over the API | ✅ pgTAP-tested, and through the API |
| Environment isolation: only Vercel Production may use the production project | ✅ unit-tested |
| Secret and service-role keys refused (build fails; runtime refuses) | ✅ unit-tested |
| Demo mode only when explicit, no fallback, `/setup` screen | ✅ unit-tested |
| Integration tests against the local stack (localhost only) | ✅ in CI |

## Writes

| API function | Database function | Screen | Success behaviour (`effects.ts`) | Status |
| --- | --- | --- | --- | --- |
| `saveMyName` | Auth anonymous sign-in, then insert or update `profiles` | Home ("Add your name", or tap your avatar) | stay, refresh | ✅ Supabase · 🟡 demo |
| `createTrip` | `create_trip()` | New trip | → People tab | ✅ Supabase · 🟡 demo |
| `updateTrip` | update `trips` | — | stay, refresh | ⬜ no screen (US-26) |
| `deleteTrip` | delete `trips` | — | → My trips | ⬜ no screen (US-27) |
| `joinTrip` | `join_trip()` | Invite link | → Plan | ✅ Supabase · 🟡 demo |
| `leaveTrip` | `leave_trip()` | People | → My trips | 🟡 |
| `resetInviteCode` | `reset_invite_code()` | People (organizer only) | stay, refresh | 🟡 |
| `setMemberRole` | `set_member_role()` | — | stay, refresh | ⬜ no screen |
| `linkEmail` | Supabase Auth | People | stay, refresh | 🟡 |
| `writeItem` | `write_itinerary_item()` | Plan | Refresh after creating, editing, changing status or deleting | ✅ Supabase |



| `setParticipation` | `set_item_participation()` | Plan | stay, refresh | ✅ Supabase |
| `createExpense` | `create_expense()` | Add a cost (equal split) | → Money | 🟡 custom split mode not built (US-11) |
| `updateExpense` | `update_expense()` | — | stay, refresh | ⬜ (US-24) |
| `deleteExpense` | `delete_expense()` | — | stay, refresh | ⬜ (US-24) |
| `joinExpenses` | `join_expense()` per id | Catch up | → Plan | 🟡 |
| `removeFromExpense` | `remove_from_expense()` | — | stay, refresh | ⬜ payer undo (US-22) |
| `recordSettlement` | `record_settlement()` | Money ("I paid") | stay, refresh | 🟡 |
| `confirmSettlement` | `confirm_settlement()` | Money (receiver) | stay, refresh | 🟡 |
| `cancelSettlement` | `cancel_settlement()` | Money | stay, refresh | 🟡 |

## Works for real in demo mode

- Navigation, day picker, "What applies to me" and "Hide ideas" filters
- Form validation (trip name and dates, join name, email, cost title and amount)
- Copying the invite link
- All money maths, using the shared engine in integer cents:
  - balances and settle-up suggestions (`balances.ts`). Money uses confirmed transfers and includes former members. Pending payments appear in history and reduce the sender’s actionable suggestions.
  - a $0 share (you're in a cost that rounded to nothing) is shown as "you're in, $0 share", not as "Not in"
  - trip budget, including free vs. not-yet-estimated items (`budget.ts`)
  - late-joiner catch-up (`catchUp.ts`): existing shares are always shown and counted, equal splits are previewed with `addMemberToEqualSplit()`, custom splits are never guessed and go to the payer

## Other gaps before the MVP

- Organizer-only screens for editing roles
- Playwright end-to-end tests (M5)

PR I connects actual linked and standalone costs with equal splits. PR J adds custom splits and authorized, revisioned correction and deletion. Both shipped together in PR #126. PR K shows the confirmed ledger and read-only settle-up suggestions. PR L enables recording, recipient confirmation and cancellation of pending external payments.
