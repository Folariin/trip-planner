# Architecture

## Overview

```
 Phone / laptop browser
          │
          ▼
 ┌──────────────────┐        ┌──────────────────────────────┐
 │  Vercel          │        │  Supabase                    │
 │  Next.js app     │◄──────►│  Postgres + Row Level Security│
 │  (pages, server  │        │  Auth (anonymous + email)    │
 │   actions)       │        │  Realtime (live updates)     │
 └──────────────────┘        └──────────────────────────────┘
          ▲                                ▲
          │ deploys on push                │ migrations on merge to main
 ┌────────┴────────────────────────────────┴─────┐
 │  GitHub: repo + Actions (CI, db-migrate)      │
 └───────────────────────────────────────────────┘
```

There is no separate backend server. The app talks to Supabase directly, and **Row Level Security (RLS)** in Postgres decides what each user can read and write. Anything that must happen atomically (joining a trip, resetting the invite code) is a Postgres function.

## Environments

| Environment | App | Database | Triggered by |
| --- | --- | --- | --- |
| Local | `npm run dev` | Your Supabase project, or local via `npx supabase start` | You |
| Preview | Vercel preview URL per PR | Same Supabase project (fine for a side project) | Opening or updating a PR |
| Production | Vercel production URL | Supabase project | Merge to `main` |

When the app has real users, create a second Supabase project for previews so tests don't touch real data.

## Data model

```
profiles           one per user (id = auth user id), display_name
trips              name, destination, dates, currency, invite_code, created_by
trip_members       trip_id + user_id, role (organizer | member), status (active | left)
items              itinerary: type, status (proposed | planned | booked), title, day, time,
                   location, url, notes, estimated_cost_cents
item_participants  who is taking part in an item (none listed = everyone)
expenses           money actually paid: amount_cents, paid_by, split_type, optional item_id
expense_shares     who an expense is split between and each person's share_cents
settlements        payments between members; confirmed_at is set by the receiver
activity           feed of what happened in the trip
```

The full schema is in [`supabase/migrations/`](../supabase/migrations/).

### Three kinds of money

| | Where it lives | Example |
| --- | --- | --- |
| **Estimated cost** | `items.estimated_cost_cents` | "The aquarium will be about $240" |
| **Actual expense** | `expenses` + `expense_shares` | "Alex paid $1,200 for the Airbnb, split 4 ways" |
| **Outstanding balance** | worked out from expenses and confirmed settlements | "Kim owes Alex $300" |

An item's estimate counts in the budget until someone records an expense for it; then the actual cost replaces it. Proposed items are kept out of the estimate.

### Participation vs. paying

`item_participants` says who is doing something. `expense_shares` says who is paying for it. They're separate on purpose: a free hike has participants and no expense, and a gift can be paid for by people who aren't at the dinner. When recording a cost, the split defaults to the item's participants.

### Lifecycle rules

- **Deleting an item keeps its expenses.** `expenses.item_id` is `on delete set null`, so money that was paid is never lost by editing the plan.
- **Leaving keeps your money.** Leaving sets `trip_members.status = 'left'`. Shares, payments and settlements stay, so balances still add up and the person can still settle up. Nobody is ever deleted from a trip.
- **Deleting a trip deletes everything in it.** Only the organizer can do it.

## Writing money: database functions only

The app never writes to `expenses`, `expense_shares`, `settlements` or `trip_members` directly; those tables are read-only to users. Every change goes through a Postgres function, which runs in a single transaction: either everything is saved or nothing is.

| Function | Who can call it | What it does |
| --- | --- | --- |
| `create_expense(trip, title, amount, payer, shares, split_type, item)` | Active members | Saves an expense and its split together |
| `update_expense(expense, title, amount, payer, shares, split_type)` | Payer, creator or organizer | Corrects an expense and re-saves its split |
| `delete_expense(expense)` | Payer, creator or organizer | Deletes an expense |
| `join_expense(expense)` | Active members | Adds you to an equal split and recalculates it |
| `remove_from_expense(expense, user)` | Payer or organizer | Takes someone out of an equal split |
| `record_settlement(trip, to_user, amount)` | Members | "I paid X", pending until confirmed |
| `confirm_settlement(settlement)` | The receiver | Confirms a payment |
| `cancel_settlement(settlement)` | Either person | Cancels an unconfirmed payment |
| `join_trip(code, name)` / `leave_trip(trip)` | Signed-in users | Join with an invite code; leave (soft) |
| `set_member_role(trip, user, role)` | Organizer | Hand over or share the organizer role |
| `reset_invite_code(trip)` | Organizer | Makes old invite links stop working |

As a safety net, a constraint trigger checks at commit that every expense's shares add up to its amount, whoever wrote them.

### Late joiners

Adding yourself to a cost only lowers everyone else's share, and the payer is still owed the same total, so `join_expense()` needs no approval. The payer is told through the activity feed and can undo it with `remove_from_expense()`. Removing someone raises everyone else's share, so only the payer or organizer can do that. Costs with a custom split can't be self-joined.

## Security

- Every table has RLS turned on.
- `is_trip_member()`: is or was in the trip. Can read it and settle up.
- `is_active_member()`: still in the trip. Can plan, and can be added to new costs.
- Only the organizer can delete a trip, reset its invite code or change roles; a trip always keeps at least one organizer.
- Members can add or remove themselves from an item; the item's creator and the organizer can manage anyone.
- The browser only ever has the **anon key**. The service role key is never used in the app.

These rules are tested in [`supabase/tests/database/permissions.test.sql`](../supabase/tests/database/permissions.test.sql) (36 checks), which runs in CI on every PR. Add tests there with every new table, policy or function.

## Frontend and the data API

Screens never call Supabase directly. Everything goes through [`src/lib/api/`](../src/lib/api/), which is the app's contract with the database:

- `types.ts`: the shapes screens use (`Trip`, `Item`, `TripExpense`, `Result<T>`, …)
- `index.ts`: one function per read or write. Each write names the database function it maps to, e.g. `createExpense()` → `create_expense()`
- Writes never throw; they return `Result<T>`, and screens show `result.error.message` with `useToast().showResult()`

**Current status: preview.** Reads return the sample trips in `sample-data.ts` (an upcoming Lisbon trip and a settled Banff trip, each complete, so the trip list and trip pages always agree). Every write returns `{ ok: false, error: { code: "not_implemented" } }`, and a banner says so (`IS_PREVIEW`). See [PREVIEW_STATUS.md](PREVIEW_STATUS.md) for the status of every interface.

**Writes go through `useMutation()`** (`src/components/useMutation.ts`), which blocks repeat taps, shows errors, and on success applies the effect defined in `src/lib/api/effects.ts`: a message, an optional next route, and a data refresh. Connecting Supabase means replacing one function body at a time, then setting `IS_PREVIEW = false`. Screens don't change.

**Screens don't do their own money maths.** Balances and suggestions come from `balances.ts` (`settleUpWithPending()` stops a sender being asked to pay twice, without acting on unconfirmed money), budgets from `budget.ts`, and catch-up previews from `catchUp.ts`, all in integer cents.

| Route | Screen |
| --- | --- |
| `/` | My trips, with a countdown to the next one |
| `/trips/new` | Create a trip |
| `/join/[code]` | Invite link (try `/join/lisbon-demo`) |
| `/trips/[id]/plan` | Day picker and timeline: statuses, participants, estimates |
| `/trips/[id]/money` | What I owe, budget, everyone's balance, pending payments, costs |
| `/trips/[id]/people` | Invite link, members, link an email, leave |
| `/trips/[id]/catch-up` | Late joiner: one cost at a time |
| `/trips/[id]/add-cost` | Record a cost with a keypad (`?item=` links it to an item) |

## Business logic

Money math lives in plain TypeScript functions with unit tests:

[`src/lib/balances.ts`](../src/lib/balances.ts)
- `splitEvenly(totalCents, memberIds)`: equal split; leftover cents go to the first people so shares always add up (matches `equal_shares()` in the database)
- `computeBalances(members, expenses, settlements)`: paid, share and net per member
- `settleUp(balances)`: a short list of payments that brings everyone to zero

[`src/lib/balances.ts`](../src/lib/balances.ts) also has
- `settleUpWithPending(confirmedBalances, pending)`: suggestions from confirmed balances, where a pending payment only reduces its sender's own suggestions (so nobody is told to pay twice). It never creates, moves or increases a suggestion for anyone else, and never asks a receiver to repay unconfirmed money.
- `shareOf(expense, member)`: a member's share in cents, `0` if they're in with a $0 share, or `null` if they're not in the split

[`src/lib/budget.ts`](../src/lib/budget.ts)
- `computeBudget(me, members, items, expenses)`: estimated trip cost, spent so far, proposed extras, my estimated share, and how many planned items have no estimate. An estimate of `0` means free; `null` means not estimated yet.

[`src/lib/catchUp.ts`](../src/lib/catchUp.ts)
- `planCatchUp(expenses, me)`: sorts costs into existing shares (always counted), equal splits I can join (previewed with `addMemberToEqualSplit()`), and custom splits the payer has to change
- `catchUpTotals(entries, selected)`: my total and the ids to send to `joinExpenses()`

Pass only **confirmed** settlements to `computeBalances()`; pass pending ones to `settleUpWithPending()` for suggestions, and show them separately.

## CI/CD

### `ci.yml`: runs on every PR and push to `main`
1. Install dependencies
2. Lint (ESLint)
3. Typecheck (`tsc --noEmit`)
4. Unit tests (Vitest)
5. Production build (`next build`)
6. Database: start a throwaway Postgres via the Supabase CLI, apply every migration, lint the functions, and run the permission tests (`supabase test db`)

### `db-migrate.yml`: runs on push to `main` when `supabase/migrations/**` changes
1. Link to the production Supabase project
2. `supabase db push` to apply new migrations

### Vercel: app deploys
Vercel's GitHub integration builds every PR as a preview and deploys `main` to production. No workflow file is needed. Turn on **"Require CI to pass"** by making `CI` a required status check on `main` in GitHub branch protection, so nothing broken gets merged.

### Secrets

Add these in **GitHub → Settings → Secrets and variables → Actions**:

| Secret | Where to find it |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Supabase dashboard → Account → Access tokens |
| `SUPABASE_PROJECT_REF` | Project settings → General → Project ID |
| `SUPABASE_DB_PASSWORD` | The database password you set when creating the project |

Add these in **Vercel → Project → Settings → Environment variables**:

| Variable | Where to find it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project settings → API |

## Cost

Everything above fits in the free tiers of GitHub, Vercel and Supabase. Note that free Supabase projects pause after a week of no activity; just restore it from the dashboard.
