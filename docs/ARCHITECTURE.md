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
profiles        one per user (id = auth user id), display_name
trips           name, destination, dates, currency, invite_code, created_by
trip_members    trip_id + user_id, role (organizer | member), joined_at
items           itinerary items: type, title, day, time, location, url, notes
expenses        a cost: amount_cents, paid_by, optional item_id, split_type
expense_shares  who an expense is split between and each person's share_cents
settlements     payments between members ("Sam paid Alex $20")
activity        feed of what happened in the trip
```

Key rules:
- **Money is integer cents.** `expense_shares.share_cents` must add up to `expenses.amount_cents`; the app checks this before saving.
- **Late joiners** are handled by adding rows to `expense_shares` for existing expenses and recalculating equal splits.
- The full schema is in [`supabase/migrations/`](../supabase/migrations/).

## Security

- Every table has RLS turned on.
- A user can only read or write rows for trips they're a member of (checked by the `is_trip_member()` function).
- Only the organizer can delete a trip or reset its invite code.
- Joining goes through the `join_trip(code, display_name)` function, which checks the invite code. Nobody can insert themselves into `trip_members` directly.
- The browser only ever has the **anon key**. The service role key is never used in the app.

## Business logic

The money math lives in [`src/lib/balances.ts`](../src/lib/balances.ts) as plain functions with unit tests:

- `splitEvenly(totalCents, memberIds)`: equal split; leftover cents go to the first people so shares always add up
- `computeBalances(expenses, settlements)`: paid, share and net per member
- `settleUp(balances)`: a short list of payments that brings everyone to zero (greedy: biggest debtor pays biggest creditor)

Keeping this out of the UI and the database makes it easy to test.

## CI/CD

### `ci.yml`: runs on every PR and push to `main`
1. Install dependencies
2. Lint (ESLint)
3. Typecheck (`tsc --noEmit`)
4. Unit tests (Vitest)
5. Production build (`next build`)
6. Validate migrations: start a throwaway Postgres in Docker via the Supabase CLI and apply every migration, so broken SQL fails the PR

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
