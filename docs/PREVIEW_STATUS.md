# What's real and what isn't

The app has two data sources (see [ARCHITECTURE.md](ARCHITECTURE.md#data-source-and-demo-mode)):
- **Supabase** (the default). Identity works: anonymous sign-in at your first action, your name, and who you are on every page. Trips and invite links aren't connected yet. Their pages show "Not connected to the database yet", and the home page says trips are on their way. Neither ever shows sample data.
- **Demo** (`NEXT_PUBLIC_DATA_SOURCE=demo` only). Sample trips from `src/lib/api/sample-data.ts`, with a banner. Saves nothing.

This page lists every MVP interface and its status, so nothing stubbed is mistaken for finished.

**Legend:** ✅ works · 🟡 demo mode only · ⬜ not built yet


## How a stubbed write behaves

Every write in `src/lib/api/index.ts` except `saveMyName` returns, in both data sources, `{ ok: false, error: { code: "not_implemented" } }`. Screens run writes through `useMutation()`, which:

1. ignores repeat taps while a write is in flight
2. on a known failure, shows the message ("Saving a cost isn't connected yet. This is a preview.") and changes nothing on screen
3. if the request itself fails (network, timeout), the outcome is unknown, so it says "We couldn't tell if that went through" and refreshes the screen
4. on success, shows the message, navigates and refreshes data as defined in `src/lib/api/effects.ts`

Step 4 never runs in the preview, but it's defined and unit-tested for every write, so connecting a write needs no screen changes.

## Data reads

In Supabase mode a read that isn't connected throws `NotConnectedError`, and the proxy keeps its pages behind `/setup` (see `SUPABASE_FEATURES` in `src/lib/api/status.ts`). In demo mode every read returns sample data.

| Read | Database source | Demo mode | Supabase mode |
| --- | --- | --- | --- |
| `getCurrentUser()` | Supabase Auth + `profiles` | sample user Kim | ✅ null for a visitor |
| `listMyTrips()` | `trips` + `trip_members` + balances | sample trips | ⬜ PR D |
| `getTrip()` | `trips` + `trip_members` + `profiles` | sample trips | ⬜ PR D |
| `getTripPreview()` | `get_trip_preview()` | invite codes `lisbon-demo`, `banff-demo` | ⬜ PR E |
| `listItems()` | `items` + `item_participants` | sample data | ⬜ PR D (read-only) |
| `listExpenses()` | `expenses` + `expense_shares` | sample data | ⬜ PR D (read-only) |
| `listSettlements()` | `settlements` | sample data | ⬜ PR D (read-only) |
| Live updates | Supabase Realtime | — | ⬜ not built |
| Activity feed | `activity` | — | ⬜ not built (US-18) |

## Identity (PR C)

| Piece | Status |
| --- | --- |
| No account from just visiting (or from link previews) | ✅ integration-tested |
| Anonymous sign-in at the first intentional action (saving your name; creating or joining a trip in PR D and E) | ✅ |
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
