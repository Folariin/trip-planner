# Trip Planner

A shared space for group trips. Create a trip, invite friends, and plan where to stay, what to do, what it costs, and who owes whom. Active members can edit the shared plan.

The main idea: **when someone joins late, they shouldn't need a recap.** They open the link, catch up on the current plan and review eligible existing costs before choosing whether to join them.

[Open Trip Planner](https://trip-planner-seven-nu.vercel.app) · [v1.0 release notes](docs/RELEASE_NOTES_1.0.md) · [Operations runbook](docs/OPERATIONS.md)

## Features

- Create a trip and invite friends with a link using a browser-bound account
- Shared day-by-day plan; each item is **proposed**, **planned** or **booked**
- Say which activities you're in, separately from who pays
- Estimated costs before anyone pays, and a trip budget: estimated total, spent so far, your share
- Record what people actually paid, split equally or by custom amounts
- Balances and deterministic suggestions to settle up, confirmed by whoever receives the money
- Late joiners: catch up, pick which existing costs you're part of, and everyone's shares update
- Leave a trip without your payments disappearing
- Live updates and an activity feed

See [docs/FEATURES.md](docs/FEATURES.md) for the full list and what's planned later.

## Status

The production app supports trip planning, expense corrections, settlement records, catch-up, departure and Activity. v1.0 feature development is complete and the project is moving to maintenance. Physical-device acceptance and release packaging are tracked in the [v1.0 checklist](docs/RELEASE_NOTES_1.0.md#physical-device-acceptance).

## What to know

- Your account stays with the browser that created it. Account recovery and linking are deferred. Keep your browser data if you need to return to a trip.
- Anyone with a current invitation link can preview limited trip information and join. An organizer can rotate the link. Former members keep access to their own financial records and eligible settlement actions.
- The app records payments made elsewhere. Use the trip's single currency and settle outside the app.
- Trip deletion is unavailable in the app. Use sample data with explicit `NEXT_PUBLIC_DATA_SOURCE=demo` when presenting the project.

See [known limitations](docs/RELEASE_NOTES_1.0.md#known-limitations) and [the issue backlog](https://github.com/Folariin/trip-planner/issues).

## Tech stack

| Part | Choice |
| --- | --- |
| App | Next.js (App Router) + TypeScript |
| Styling | Tailwind CSS and local UI components |
| Database, auth, realtime | Supabase (Postgres, anonymous sign-in, Realtime, Row Level Security) |
| Hosting | Vercel |
| Tests | Vitest, pgTAP and Playwright browser scripts |
| CI/CD | GitHub Actions |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together.

## Getting started

### Requirements

- Node.js 22+
- A free [Supabase](https://supabase.com) project
- (Optional) [Supabase CLI](https://supabase.com/docs/guides/cli) to run the database locally

### Setup

```bash
git clone <your-repo-url>
cd trip-planner
npm ci
cp .env.example .env.local   # then fill in the settings for the local or development stack
```

For a personal hosted development project, link and explicitly target that project. For the shared development project, migrations deploy after merging to `main`. See [Deployment and recovery](docs/ARCHITECTURE.md#migration-strategy) for the manual workflow and production release setup. For a local stack, use `npm run db:start` instead.

```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push --remote
```

In the Supabase dashboard, turn on **Authentication → Sign In / Providers → Anonymous sign-ins** so friends can join without an account.

Run the app:

```bash
npm run dev
```

Open http://localhost:3000.

### Useful scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm test` | Run unit tests |
| `npm run db:test` | Run database permission and privilege tests (needs `npm run db:start`) |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the local database |
| `npm run test:integration` | Integration tests against the local stack (set `SUPABASE_TEST_URL`, `SUPABASE_TEST_KEY`, and fixture-only `SUPABASE_TEST_SERVICE_ROLE_KEY` from the local CLI `API_URL`, `ANON_KEY`, and `SERVICE_ROLE_KEY`) |

## Project structure

```
.
├── .github/
│   ├── workflows/
│   │   ├── ci.yml              # lint, typecheck, test, build on every PR
│   │   └── db-migrate.yml      # verifies both databases before promoting the exact CI-passed commit
│   ├── ISSUE_TEMPLATE/
│   └── pull_request_template.md
├── docs/
│   ├── FEATURES.md
│   ├── USER_STORIES.md
│   ├── DEV_TASKS.md
│   └── ARCHITECTURE.md
├── src/
│   ├── app/                    # Next.js pages
│   └── lib/
│       ├── balances.ts         # cost splitting and settle-up logic
│       ├── balances.test.ts
│       ├── budget.ts           # estimated trip cost and my share
│       ├── catchUp.ts          # late-joiner catch-up maths
│       ├── api/                # typed data API, demo data and mutation recovery
│       ├── budget.test.ts
│       ├── money.ts            # cents helpers
│       └── supabase/           # Supabase clients
├── supabase/
│   ├── config.toml
│   ├── migrations/             # database schema, one file per change
│   └── tests/database/         # permission and money-rule tests (pgTAP)
└── .env.example
```

## Docs

- [Features](docs/FEATURES.md): what the app does, now and later
- [User stories](docs/USER_STORIES.md): what each kind of user needs, with acceptance criteria
- [Dev tasks](docs/DEV_TASKS.md): the build plan, broken into milestones
- [Architecture](docs/ARCHITECTURE.md): infrastructure, data model, security and CI/CD
- [Preview status](docs/PREVIEW_STATUS.md): deployed capabilities and limits

- [Backlog audit](docs/BACKLOG_AUDIT.md) and [beta roadmap](docs/BETA_READINESS.md) document post-M4 priorities.

## Conventions

- **Money is stored in cents** as integers (`$45.50` → `4550`). Never use floats for money.
- **Money is written through database functions** (`create_expense()` and friends), never by inserting rows directly. See [ARCHITECTURE.md](docs/ARCHITECTURE.md#writing-money-database-functions-only).
- **New tables, policies or functions come with permission tests** in `supabase/tests/database/`.
- **Branches:** `feat/...`, `fix/...`, `chore/...`. Open a PR into `main`; CI must pass before merging.
- **Database changes** always go in a new file in `supabase/migrations/`. Never edit a migration that has already run.

Production release setup and recovery are documented in the [release runbook](docs/RELEASE.md).
