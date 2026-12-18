# Dev tasks

Story IDs refer to [USER_STORIES.md](USER_STORIES.md). This milestone history tracks delivered work and remaining acceptance criteria. See [the issue audit](BACKLOG_AUDIT.md) for the complete open backlog.

Sizes: **S** = an evening, **M** = a weekend, **L** = more than a weekend.

## Rules for every milestone

These aren't saved for the end:

- **Mobile first.** Build and check every screen at phone width first. Most people arrive from a link in a group chat.
- **Tests with the feature.** Logic gets unit tests (`npm test`). Every new table, policy or database function gets permission tests in `supabase/tests/` (`npm run db:test`), in the same PR.
- **Money goes through database functions.** Never write to `expenses`, `expense_shares` or `settlements` directly; use the current versioned expense writers, `write_expense_enrollment()` and `write_settlement()`, so an expense and its split are saved together.
- **One source of truth for money math.** `src/lib/balances.ts` and `src/lib/budget.ts`; screens don't do their own arithmetic.

---

## Milestone 0: Setup

Done in the initial commits:
- [x] Repo, docs, Next.js + Tailwind skeleton
- [x] Database schema with Row Level Security, money rules and permission tests
- [x] Balance, settle-up and budget logic with unit tests
- [x] CI (lint, typecheck, unit tests, build, migrations, permission tests) and migration deploy

Done:
- [x] Create a Supabase project (production)
- [x] Add GitHub secrets for the migration workflow
- [x] Commit `package-lock.json`
- [x] Fix the migration workflow for CLI 3.x, pin the CLI, add *Verify infrastructure*

Needed before migrations can reach production:
- [x] Give the Supabase access token permission to read the project's database (pooler) and auth configuration, then run *Verify infrastructure* (see [ARCHITECTURE.md](ARCHITECTURE.md#verify-inframyml-checks-a-projects-setup-read-only))

To do by hand:
- [x] Turn on anonymous sign-ins in both projects (checked by *Verify infrastructure*)
- [x] Set `SUPABASE_TARGET=production` on the `production` GitHub environment
- [x] Set the repository variable `SUPABASE_PRODUCTION_PROJECT_REF` to the production project ref
- [x] Set `NEXT_PUBLIC_SUPABASE_URL` and the key in Vercel (Production)
- [x] Create the development Supabase project, add the `development` GitHub environment with `SUPABASE_TARGET`, `SUPABASE_DEV_PROJECT_REF`, `SUPABASE_DEV_DB_PASSWORD` and `SUPABASE_DEV_ACCESS_TOKEN` (see [ARCHITECTURE.md](ARCHITECTURE.md#environments)), and point Vercel Preview at it
- [x] Protect `main` through the active ruleset requiring PRs and all three strict CI checks

**Done when:** a merge to `main` deploys the app to Vercel and the schema to Supabase, with all checks green.

---

## Milestone 1: App shell, trips and joining

Goal: a friend opens a link on their phone and lands in a shared trip.

- [x] **M** App shell: mobile-first layout, trip navigation (Overview / Plan / Money / People / Activity) and base components (button, input, card, sheet, avatar)
- [x] **S** Loading, empty and error state components
- [x] Next.js proxy that refreshes the Supabase session on each request
- [x] Typed browser and server Supabase clients
- [x] Explicit demo mode; Supabase by default, never a silent fallback to sample data
- [x] Explicit API grants (automatic grants are off on the development project), tested in pgTAP and through the API
- [x] Integration tests against the local Supabase stack in CI
- [x] Generate Supabase TypeScript types (`npm run db:types`), with a drift check in CI
- [x] **M** Anonymous sign-in and name prompt (US-04). Sign-in at the first intentional action; joining with a name is in the invite link task below
- [x] **M** Create trip form with validation (US-01)
- [x] **S** My trips page (US-02)
- [x] Edit trip details (US-26): actor-bound revisions, receipts, currency integrity and Activity
- [ ] Delete trip with confirmation (US-27). Direct API deletion is disabled pending #84/#92.
- [x] **M** Invite link page: preview trip, enter name, join (US-03, US-04)
- [x] **S** Confirmed organizer invite rotation with exact recovery (US-05). Verify on the hosted development and production release. [#56](https://github.com/Folariin/trip-planner/issues/56)
- [x] **S** Members list with confirmed organizer handover
- [ ] **S** Link an email to an anonymous account (US-06)

**Done when:** you create a trip on your laptop, join it from your phone, and both see the same members.

---

## Milestone 2: Trip planning

Goal: the app is useful before anyone has paid for anything.

- [x] **M** Add/edit item form with type, status, day, time, link and estimated cost (US-07, US-09)
- [x] **M** Day-by-day itinerary with Unscheduled section and status badges (US-08, US-20)
- [x] **S** Delete item; confirmation says any expense is kept (US-09)
- [x] **S** Change an item's status; filter out proposed items (US-20)
- [x] **M** "I'm in / I'm out" on items, participant avatars, and distinct Everyone and Nobody modes (US-21)
- [x] **M** Trip overview with estimated budget using `computeBudget()` (US-19, US-28)
- [x] **M** Realtime for item and participant changes via the shared activity invalidation subscription (US-07)

**Done when:** a group can plan a trip together, see what's decided vs. just an idea, and see what it will cost each of them.

---

## Milestone 3: Money

Goal: record real spending and settle up correctly.

- [x] **M** Record-a-cost form: amount, payer, split between (defaults to participants), equal split, saved with `create_expense()` (US-10)
- [x] **S** Custom split mode with sum check (US-11)
- [x] **S** Standalone expenses (US-12)
- [x] **M** Edit and delete an expense with `update_expense()` / `delete_expense()` (US-24)
- [ ] **S** Show estimate vs. actual on items and in the overview (US-25, US-28)
- [x] **M** Money balances and settle-up suggestions using the shared balance engine (US-13)
- [x] **M** Settle up: "I paid", pending payments, receiver confirms, cancel (US-14)

**Done when:** recorded costs reconcile with the confirmed ledger, and only eligible active users can make expense corrections.

---

## Milestone 4: Late joiners and leaving

Goal: the feature this app exists for.

- [x] **M** Catch up screen: booked / planned / proposed and estimated cost per person (US-15)
- [x] **M** Join existing equal costs with an atomic share preview and confirmation (US-16)
- [x] **S** In-app payer notice and guarded undo (US-22)
- [x] **S** "What applies to me" filter (US-17)
- [x] **M** Confirm departure, preserve financial obligations and show former members (US-23)
- [x] **M** Activity feed with cursor pagination and Realtime refresh (US-18)

**M4 acceptance audit:** US-15, US-16, US-17, US-18, US-22 and US-23 are implemented and verified across PRs M through P. Invite revocation controls, notification delivery outside the app and account recovery remain outside this milestone. Activity uses the event details captured at the time, so records that predate detailed payloads do not show reconstructed share changes.

---

## Milestone 5: Beta with real trips

- [ ] **M** Consolidate and require browser journey coverage in CI. Existing Playwright scripts cover portions of the create → join → plan → record costs → catch up → settle journey.
- [ ] **S** Accessibility pass: keyboard, screen reader labels, contrast
- [ ] **S** Performance pass on a mid-range phone over mobile data
- [ ] **S** Check every screen on real phones (iOS Safari, Android Chrome)
- [ ] **S** Money edge cases: 1-cent splits, very large amounts, someone leaving mid-trip
- [ ] **M** Plan a real trip with it; collect what was confusing or missing

See [Beta readiness](BETA_READINESS.md) for PR order, gates and the real-trip test plan. See [Backlog audit](BACKLOG_AUDIT.md) for issue proposals.

**Then:** pick the next features from [FEATURES.md](FEATURES.md#later-after-the-first-real-trip) based on what real groups needed.
