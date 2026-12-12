# What's real and what isn't

The app has two data sources (see [ARCHITECTURE.md](ARCHITECTURE.md#data-source-and-demo-mode)):
- **Supabase** (the default). The foundations are in place: typed clients, session refresh, explicit API grants, and integration tests against a local stack. No read or write is connected yet, so Supabase mode shows "Not connected to the database yet", never sample data.
- **Demo** (`NEXT_PUBLIC_DATA_SOURCE=demo` only). Sample trips from `src/lib/api/sample-data.ts`, with a banner. Saves nothing.

This page lists every MVP interface and its status, so nothing stubbed is mistaken for finished.

**Legend:** ✅ works · 🟡 demo mode only · ⬜ not built yet


## How a stubbed write behaves

Every write in `src/lib/api/index.ts` returns, in both data sources, `{ ok: false, error: { code: "not_implemented" } }`. Screens run writes through `useMutation()`, which:

1. ignores repeat taps while a write is in flight
2. on a known failure, shows the message ("Saving a cost isn't connected yet. This is a preview.") and changes nothing on screen
3. if the request itself fails (network, timeout), the outcome is unknown, so it says "We couldn't tell if that went through" and refreshes the screen
4. on success, shows the message, navigates and refreshes data as defined in `src/lib/api/effects.ts`

Step 4 never runs in the preview, but it's defined and unit-tested for every write, so connecting a write needs no screen changes.

## Data reads

In Supabase mode every read throws `NotConnectedError` until it's implemented. In demo mode every read returns sample data.

| Read | Database source | Demo mode | Supabase mode |
| --- | --- | --- | --- |
| `getCurrentUser()` | Supabase Auth + `profiles` | sample user Kim | ⬜ PR C |
| `listMyTrips()` | `trips` + `trip_members` + balances | sample trips | ⬜ PR D |
| `getTrip()` | `trips` + `trip_members` + `profiles` | sample trips | ⬜ PR D |
| `getTripPreview()` | `get_trip_preview()` | invite codes `lisbon-demo`, `banff-demo` | ⬜ PR E |
| `listItems()` | `items` + `item_participants` | sample data | ⬜ PR D (read-only) |
| `listExpenses()` | `expenses` + `expense_shares` | sample data | ⬜ PR D (read-only) |
| `listSettlements()` | `settlements` | sample data | ⬜ PR D (read-only) |
| Live updates | Supabase Realtime | — | ⬜ not built |
| Activity feed | `activity` | — | ⬜ not built (US-18) |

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
| `createTrip` | insert `trips` | New trip | → People tab to invite friends | 🟡 |
| `updateTrip` | update `trips` | — | stay, refresh | ⬜ no screen (US-26) |
| `deleteTrip` | delete `trips` | — | → My trips | ⬜ no screen (US-27) |
| `joinTrip` | `join_trip()` | Invite link | → Catch up | 🟡 |
| `leaveTrip` | `leave_trip()` | People | → My trips | 🟡 |
| `resetInviteCode` | `reset_invite_code()` | People (organizer only) | stay, refresh | 🟡 |
| `setMemberRole` | `set_member_role()` | — | stay, refresh | ⬜ no screen |
| `linkEmail` | Supabase Auth | People | stay, refresh | 🟡 |
| `createItem` | insert `items` | — | → Plan | ⬜ no add/edit item form (US-07) |
| `updateItem` | update `items` | — | stay, refresh | ⬜ (US-09) |
| `setItemStatus` | update `items.status` | — | stay, refresh | ⬜ (US-20) |
| `deleteItem` | delete `items` | — | stay, refresh | ⬜ (US-09) |
| `setParticipation` | `item_participants` | Plan ("I'm in") | stay, refresh | 🟡 |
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
  - balances and settle-up suggestions (`balances.ts`). Balances use confirmed payments only; a pending payment only reduces its sender's own suggestions (`settleUpWithPending`), and never creates or changes anyone else's
  - a $0 share (you're in a cost that rounded to nothing) is shown as "you're in, $0 share", not as "Not in"
  - trip budget, including free vs. not-yet-estimated items (`budget.ts`)
  - late-joiner catch-up (`catchUp.ts`): existing shares are always shown and counted, equal splits are previewed with `addMemberToEqualSplit()`, custom splits are never guessed and go to the payer

## Other gaps before the MVP

- Auth: anonymous sign-in, session refresh proxy, name prompt (M1)
- Supabase TypeScript types and the type-drift check in CI
- Organizer-only screens for editing roles
- Playwright end-to-end tests (M5)
