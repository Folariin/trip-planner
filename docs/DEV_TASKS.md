# Dev tasks

The build plan, in order. Each milestone ends with something usable. Story IDs refer to [USER_STORIES.md](USER_STORIES.md).

Tip: turn each task into a GitHub issue and use a GitHub Project board with columns **To do → In progress → Done**.

Sizes: **S** = an evening, **M** = a weekend, **L** = more than a weekend.

---

## Milestone 0: Setup ✅ (done in the initial commit)

- [x] Repo, README and docs
- [x] Next.js + TypeScript + Tailwind skeleton
- [x] Database schema and Row Level Security (`supabase/migrations/`)
- [x] Balance and settle-up logic with unit tests
- [x] CI pipeline (lint, typecheck, test, build)
- [x] Migration pipeline (applies schema on merge to `main`)

### Things you need to do by hand
- [ ] **S** Create a Supabase project; copy URL and anon key into `.env.local`
- [ ] **S** Turn on anonymous sign-ins in Supabase
- [ ] **S** Import the repo into Vercel; add the same env vars there
- [ ] **S** Add GitHub secrets for the migration workflow (see [ARCHITECTURE.md](ARCHITECTURE.md#secrets))
- [ ] **S** Run `npm install` and commit `package-lock.json`
- [ ] **S** Protect `main`: require PRs and the CI check to pass

---

## Milestone 1: Trips and joining

Goal: create a trip and get friends into it.

- [ ] **S** Add a Next.js proxy (middleware) that refreshes the Supabase session on each request (see Supabase's Next.js SSR guide)
- [ ] **M** Anonymous sign-in flow and a "who are you?" name prompt (US-04)
- [ ] **S** Generate Supabase TypeScript types (`npm run db:types`) and use them in queries
- [ ] **M** Create trip form with validation (US-01)
- [ ] **S** My trips page (US-02)
- [ ] **M** Invite link page: preview trip, enter name, join via `join_trip` function (US-03, US-04)
- [ ] **S** Reset invite link (US-05)
- [ ] **S** Members list on the trip page

**Done when:** you can create a trip on your laptop and join it from your phone.

---

## Milestone 2: Itinerary

- [ ] **M** Add/edit item form with all types (US-07, US-09)
- [ ] **M** Day-by-day view with Unscheduled section (US-08)
- [ ] **S** Delete with confirmation (US-09)
- [ ] **M** Realtime: subscribe to `items` changes and update the view (US-07)

**Done when:** two people can build a plan together and see each other's changes live.

---

## Milestone 3: Costs and balances

- [ ] **M** Cost form on items: amount, payer, participants, equal split (US-10)
- [ ] **S** Custom split mode with sum check (US-11)
- [ ] **S** Standalone expenses (US-12)
- [ ] **M** Balances page using `src/lib/balances.ts` (US-13)
- [ ] **M** Settle up list and "mark as paid" (US-14)

**Done when:** after logging a few costs, the settle-up list matches what you'd work out by hand.

---

## Milestone 4: Late joiners

- [ ] **M** Catch up screen after joining (US-15)
- [ ] **M** "Include in existing costs" checklist with recalculated shares (US-16)
- [ ] **S** "What applies to me" filter (US-17)

**Done when:** a 5th friend joins a 4-person trip and balances update correctly.

---

## Milestone 5: Polish for the first real trip

- [ ] **M** Activity feed from the `activity` table (US-18)
- [ ] **S** Link an email to an anonymous account (US-06)
- [ ] **S** Empty states, loading states and error messages
- [ ] **S** Mobile layout pass (most people will use it on a phone)
- [ ] **S** Basic page tests with Playwright for create → join → add cost

**Then:** use it to plan a real trip, write down everything annoying, and pick the next features from [FEATURES.md](FEATURES.md#later-after-the-first-real-trip).
