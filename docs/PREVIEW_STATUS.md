# Frontend preview: what's real and what isn't

The app currently runs on sample data (`src/lib/api/sample-data.ts`) and saves nothing. This page lists every MVP interface and its status, so nothing stubbed is mistaken for finished.

**Legend:** ✅ works in the preview · 🟡 UI built, save is stubbed · ⬜ not built yet

## How a stubbed write behaves

Every write in `src/lib/api/index.ts` returns `{ ok: false, error: { code: "not_implemented" } }`. Screens run writes through `useMutation()`, which:

1. ignores repeat taps while a write is in flight
2. on a known failure, shows the message ("Saving a cost isn't connected yet. This is a preview.") and changes nothing on screen
3. if the request itself fails (network, timeout), the outcome is unknown, so it says "We couldn't tell if that went through" and refreshes the screen
4. on success, shows the message, navigates and refreshes data as defined in `src/lib/api/effects.ts`

Step 4 never runs in the preview, but it's defined and unit-tested for every write, so connecting a write needs no screen changes.

## Data reads

| Read | Database source | Status |
| --- | --- | --- |
| `getCurrentUser()` | Supabase Auth + `profiles` | 🟡 always returns sample user Kim |
| `listMyTrips()` | `trips` + `trip_members` + balances | 🟡 sample trips |
| `getTrip()` | `trips` + `trip_members` + `profiles` | 🟡 sample trips |
| `getTripPreview()` | `get_trip_preview()` | 🟡 sample invite codes `lisbon-demo`, `banff-demo` |
| `listItems()` | `items` + `item_participants` | 🟡 sample data |
| `listExpenses()` | `expenses` + `expense_shares` | 🟡 sample data |
| `listSettlements()` | `settlements` | 🟡 sample data |
| Live updates | Supabase Realtime | ⬜ not built |
| Activity feed | `activity` | ⬜ not built (US-18) |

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

## Works for real in the preview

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
