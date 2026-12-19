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
          │ releases after verification                │ migrations on merge to main
 ┌────────┴────────────────────────────────┴─────┐
 │  GitHub: repo + Actions (CI, db-migrate)      │
 └───────────────────────────────────────────────┘
```

There is no separate backend server. The app talks to Supabase directly, and **Row Level Security (RLS)** in Postgres decides what each user can read and write. Anything that must happen atomically (joining a trip, resetting the invite code) is a Postgres function.

## Environments

There are two Supabase projects, so previews and testing never touch real trips:

| Environment | App | Supabase project | Schema changes applied by |
| --- | --- | --- | --- |
| Local | `npm run dev` | Local stack (`npm run db:start`), or the development project | `npx supabase db reset` (local) |
| Development / preview | Vercel preview URL per PR | **development** project | Automatically on `main`, before production |
| Production | Vercel production URL | **production** project | Automatically on `main`, after development verification |

GitHub keeps each project's settings in a matching **GitHub environment** (Settings → Environments). **Development settings have their own names**, so a development job never refers to a production secret at all:

| Where | Name | Kind | Value |
| --- | --- | --- | --- |
| Repository | `SUPABASE_PRODUCTION_PROJECT_REF` | variable | the production project ref (not a secret: it's in the project URL) |
| `production` environment | `SUPABASE_TARGET` | variable | `production` |
| `production` environment (or repository) | `SUPABASE_PROJECT_REF` | variable or secret | production project ref |
| `production` environment (or repository) | `SUPABASE_DB_PASSWORD` | secret | production database password |
| `production` environment (or repository) | `SUPABASE_ACCESS_TOKEN` | secret | access token for production |
| `development` environment | `SUPABASE_TARGET` | variable | `development` |
| `development` environment | `SUPABASE_DEV_PROJECT_REF` | variable | development project ref |
| `development` environment | `SUPABASE_DEV_DB_PASSWORD` | secret | development database password |
| `development` environment | `SUPABASE_DEV_ACCESS_TOKEN` | secret | access token for development (can be the same token) |

The access token needs permission to read the project, its database pooling config (`database_pooling_config_read`) and its auth config (`auth_config_read`).

Guard rails:
- **No inheritance.** The reusable migration job and standalone verification have one "Load … settings" step per target, guarded by `if:` (`.github/scripts/load-target-settings.sh`), and each references only its own target's names. GitHub fills in a missing environment secret from the repository, so referencing `secrets.SUPABASE_DB_PASSWORD` in a development job could quietly hand it the production password. With the split, a missing development setting is just empty, and the job fails.
- **Never production from development.** `.github/scripts/supabase-target.sh` refuses a development job unless:
  - the `development` environment sets `SUPABASE_TARGET=development` and its own `SUPABASE_DEV_PROJECT_REF`, access token and password
  - `SUPABASE_PRODUCTION_PROJECT_REF` is set, and the development ref is **not** the production ref
- **Production matches itself.** A production job fails if its ref differs from `SUPABASE_PRODUCTION_PROJECT_REF`. It warns while that variable or `SUPABASE_TARGET` is unset.
- **Mix-ups fail.** A job fails if `SUPABASE_TARGET` names a different environment than the one it runs in.
- **CI keeps it that way.** `.github/scripts/tests/test-workflow-isolation.sh` fails CI if any job-level `env:` references a secret, or if a step uses one target's names without that target's guard.

### In the app

The app checks its own Supabase settings against where it's running (`src/lib/config.ts`), so a wrong variable in Vercel or `.env.local` shows the `/setup` screen instead of reaching the wrong project:

| Running as | Decided by | May use | Refused |
| --- | --- | --- | --- |
| Production | `NEXT_PUBLIC_VERCEL_ENV=production` (set by Vercel) | the production project only | any other project, or a local stack |
| Preview | `NEXT_PUBLIC_VERCEL_ENV=preview`, or a custom Vercel environment | the development project | the production project, or a local stack |
| Development | Vercel's `development`, or not on Vercel at all (`npm run dev`, CI, self-hosted) | the development project or the local stack | the production project |

- The app knows which project is production from **`NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF`**, set in every Vercel environment and in `.env.local`. It isn't needed for the local stack. Without it, a hosted URL is refused.
- `NEXT_PUBLIC_SUPABASE_URL` must be `https://<project-ref>.supabase.co` or the local stack, because the project has to be identifiable. A custom domain is refused.
- A legacy anon key names its project. If that isn't the URL's project, the app refuses it.
- Anything not on Vercel counts as development, so a production build can only reach production on Vercel. It relies on Vercel's system environment variables, which are exposed by default (Project → Settings → Environment Variables → "Automatically expose System Environment Variables"). If that's turned off, production shows `/setup` rather than guessing.

### Supabase keys in the app

Only **publishable** (`sb_publishable_…`) or **legacy anon** keys may be in `NEXT_PUBLIC_*` variables, because Next.js copies those into the JavaScript every browser downloads.
- `next build` fails if any `NEXT_PUBLIC_*` variable holds a secret (`sb_secret_…`) or service-role key, naming the variable but not the value (`next.config.ts`, using `src/lib/supabase/keys.ts`).
- At runtime, the app also refuses such a key and anything it doesn't recognise as a public key, even in the key variable it isn't using.
- If a secret key was ever in a `NEXT_PUBLIC_*` variable, rotate it in the Supabase dashboard: an earlier build may have shipped it.

### Migration strategy

1. Write a new file in `supabase/migrations/`. CI applies every migration to a throwaway database and runs the permission tests.
2. The PR also runs a **dry run against production**, showing exactly what merging would apply.
3. A push to main waits for CI on that exact SHA, applies and verifies development and then production, and stages a Vercel Production build. The workflow rechecks the commit before promoting it.
4. See the [release setup and recovery runbook](RELEASE.md) for owner configuration, manual dry runs and retries.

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
- **Trip deletion is disabled for API roles.** The organizer-only RLS policy alone does not grant DELETE. A guarded confirmation workflow remains in #84/#92. The migration preserves all existing trips and records.

## Writing money: database functions only

The app never writes to `expenses`, `expense_shares`, `settlements` or `trip_members` directly; those tables are read-only to users. Changes to these tables go through transactional Postgres functions.

| Current API | Authorization and effect |
| --- | --- |
| `create_expense()` | Active member; atomically records linked or standalone costs with equal or custom shares |
| `update_expense()`, `delete_expense()` | Active payer, recorder or organizer; revisioned correction or deletion with the additional former-member and payer protections below |
| `write_expense_enrollment()` | Active actor enrolls themselves; active payer or organizer can remove an eligible active participant |
| `write_settlement()` | Current and former members subject to ledger eligibility; recipient confirms and either party can cancel while pending |
| `write_itinerary_item()`, `set_item_participation()` | Active members; attendance management is limited to the creator and organizers, with self-service for ordinary members |
| `join_trip()`, `write_trip_membership()` | Authenticated invite join/rejoin; confirmed departure and organizer role changes use the membership writer |
| `get_trip_preview()`, `get_trip_invite()`, `rotate_trip_invite()`, `recover_invite_join()` | Bearer preview, active-member sharing state, revisioned organizer rotation and receipt-only join recovery. Legacy reset execution is revoked |

Legacy expense join/remove, standalone payment and membership mutation RPCs are revoked for API roles. The versioned functions enforce actor binding, revisions where needed and exact-retry receipts.

As a safety net, a constraint trigger checks at commit that every expense's shares add up to its amount, whoever wrote them.

### Itinerary writes

Plan uses the existing paginated Supabase reads. The day tabs include every populated item date, even outside the trip dates, and the calendar strip pages through 60 consecutive days at a time. A date picker jumps directly to any date in the range. Unscheduled contains undated items. Active members can save details and change status in the same form.

Direct API writes to item rows are revoked. Both the editor and the write RPC use the same Unicode edge trimming and code-point limits. Links use an explicit HTTP(S) subset with ASCII hostname labels, valid ports, and percent-encoded non-ASCII paths. The write RPC validates JSON field types, checks and locks active membership, and checks a row revision on edit or delete. A private receipt stores a request fingerprint and the result ID, so a retry cannot create a duplicate or resurrect a deleted item. An uncertain request can be retried with the same actor, ID and payload from session storage. A failed retry leaves it pending. A confirmed save or explicit abandonment clears it. The recovery prompt identifies the operation and item. Former members can still see and dismiss a pending change, but confirming it requires active membership. Receipts currently live with the trip. [Issue #117](https://github.com/Folariin/trip-planner/issues/117) tracks safe retention and cleanup. The editor preserves fields after a refusal. For a stale revision it shows the latest server values and requires a decision before saving against that revision. Deletion cascades to participation rows, and the existing expense foreign key sets the item reference to null. Create, edit, status and delete events are written to activity. Other sessions receive trip-scoped activity insert notifications and refresh authoritative data.

### Participation and estimates

An item defaults to Everyone, which follows active trip membership. The first opt-out makes a selected list from the active members who remain in. In selected mode an empty list means Nobody, and new members need to be added explicitly. Active creators and organizers can manage the list and restore Everyone. Ordinary members can change only their own attendance. Legacy items with participant rows keep their selected lists. Attendance writes bind to the signed-in identity that rendered Plan. The RPC locks the trip, active membership rows in user-ID order, then the item. Joining locks the trip before changing membership. Leaving serializes on membership and removes that member from selected lists. When the outcome of a write is uncertain, Plan asks the user to reload and inspect the current roster before choosing again.

Plan reads the mode and participant array together through the paginated security-invoker itinerary view. Both the view and its source tables enforce existing visibility. Attendance changes do not modify paid shares. The budget engine uses the same effective participants for an unpaid estimate, allocates cents in active membership order, and reports estimates without participants as unallocated group costs. Overview shows recorded spending separately from the forecast. Other sessions refresh through the trip's Realtime invalidation. Upcoming items include all of today in the time zone of the viewing device. Item dates and wall-clock times are used as entered. Undated items remain in Plan. Personal forecasts include recorded former-member shares. Their sum plus unallocated costs reconciles with the group forecast, with unpaid proposed estimates shown separately.

### Late joiners

The explicit enrollment workflow previews share changes and applies them through `write_expense_enrollment()`. Payer notices and guarded undo are in Money. Activity independently preserves recorded history. Custom splits use the authorized expense correction workflow.

## Security

- Every table has RLS turned on.
- `is_trip_member()`: is or was in the trip. Settlement eligibility uses historical membership; raw trip reads require active membership.
- `is_active_member()`: still in the trip. Can plan, and can be added to new costs.
- Only active organizers can rotate an invite code or change organizer roles. API roles cannot delete trips. The membership writer prevents voluntary departure or demotion of the last active organizer.
- Members can add or remove themselves from an item; the item's creator and the organizer can manage anyone.
- The browser only ever has the **publishable (anon) key**. The service role key is never used in the app.

These rules are tested in the [pgTAP suite](../supabase/tests/database) and integration tests. Add permission coverage with every new table, policy or function.

### API privileges

RLS decides which rows a user sees; **grants** decide whether the API role can touch a table or call a function at all. Supabase projects differ: the development project doesn't grant new tables to the API roles automatically, and older projects grant everything. So privileges are explicit (migration `20261212000000_explicit_api_grants.sql`), and every environment is identical:

| Role | Tables | Functions |
| --- | --- | --- |
| `anon` (no session) | none | `get_trip_preview(code)` only |
| `authenticated` | `profiles` select, insert (id, display_name), update (display_name) · `trips` column reads and validated creation inputs, with metadata updates through the guarded RPC, `items` select only · `item_participants` and `itinerary_items` select only · `trip_members`, `expenses`, `expense_shares`, `settlements`, `activity` **select only** | explicitly granted app functions and policy helpers in `private` (see below) |
| `PUBLIC` | — | none |

**RLS helpers aren't API functions.** The policies need security definer helpers: `is_trip_member`, `is_active_member`, `is_trip_organizer`, `shares_a_trip_with` and `item_trip`. These must not be callable over the API, or any signed-in user could ask whether someone is in a trip, or which trip an item belongs to. Migration `20261212010000_private_rls_helpers.sql` handles this:
- **The helpers live in a `private` schema.** The API roles may execute them, because policies run as the caller, but they have **no usage on the schema**. So PostgREST and GraphQL can't resolve them, and policies still call them because a stored policy doesn't look names up.
- **`public` keeps wrappers with the old names.** Only the database owner can execute them, for the database functions that call the helpers (`join_trip`, `create_expense`, …).
- **`can_manage_expense` isn't callable through the API.** Only database functions use it.

`grants.test.sql` checks this, and the integration tests call each helper over the API as an outsider and as a member, expecting an error both times.

Rules for new migrations:
- **Grant explicitly.** A new table or function has no API access until the migration grants it.
- **Revoke PUBLIC on every new function** (`revoke execute on function … from public`). Postgres lets every role execute a new function by default, and that can't be switched off per schema.
- **Put new RLS helpers in `private`**, granted to `authenticated` only, never in `public`. If another database function needs one by name, add an owner-only wrapper in `public`.
- **Update [`grants.test.sql`](../supabase/tests/database/grants.test.sql).** It lists every expected privilege in `public` and `private` and fails on anything missing or extra, including a forgotten PUBLIC execute.
- **Never edit a deployed migration.** Fix things in a new one.

## Frontend and the data API

Screens never call Supabase directly. Everything goes through [`src/lib/api/`](../src/lib/api/), which is the app's contract with the database:

- `types.ts`: the shapes screens use (`Trip`, `Item`, `TripExpense`, `Result<T>`, …)
- `server.ts`: **reads**, for server components only (they'll use the cookie-based server client)
- `index.ts`: **writes**, safe to import from client components. Each write names the database function it maps to, e.g. `createExpense()` → `create_expense()`. Writes never throw; they return `Result<T>`, and screens show `result.error.message`.
- `sources/demo.ts` and `sources/supabase.ts`: the two data sources behind the reads

### Data source and demo mode

| `NEXT_PUBLIC_DATA_SOURCE` | Reads come from | Shown |
| --- | --- | --- |
| unset or `supabase` (default) | the Supabase project in `NEXT_PUBLIC_SUPABASE_URL` | the app |
| `demo` | the built-in sample trips (`sample-data.ts`) | the app, with a "Demo mode" banner |
| anything else | nothing | `/setup`, naming the problem |

**There is no fallback to sample data.** If Supabase is misconfigured, or a read isn't connected or fails, the app shows an error. Sample data appears only when `demo` is set explicitly.

The proxy (`src/proxy.ts`) checks this before any page renders, **feature by feature**. Each page belongs to a feature (`featureForPath()` in `src/lib/api/status.ts`): `/` is identity, `/trips/**` is trips, `/join/**` is invitations. In Supabase mode, a feature whose reads aren't connected yet (`SUPABASE_FEATURES`) has its pages rewritten to `/setup?feature=…`, which says so. A misconfigured app sends every page there, with the problems. Messages name the variable and the problem, never a value. Those pages' reads never run, and nothing falls back to sample data.

The capability table gates app actions and standalone routes. The deployed app connects itinerary, participation, expenses, enrollment, settlements and membership writes as well as profile, trip creation and joining. Trip editing is available from People. Trip deletion and email linking are unconnected. Active organizers rotate invitation links from People. The app uses the named setup state for unavailable standalone routes. See [deployed capabilities](PREVIEW_STATUS.md).

### Identity: anonymous accounts and profiles

Friends shouldn't need to sign up. Each person gets an **anonymous Supabase account**, kept in cookies on their device, and a **profile** (`profiles.display_name`) with the name the trip sees.

- **Nobody is signed in by visiting.** Nothing on the server or in the proxy signs anyone in. So crawlers and link previews never create accounts. An account is created only at a person's **first intentional action**. Saving a name from home or as part of trip creation starts that session. A creator's trip form stays mounted while the name prompt is open. Joining starts or reuses the same session when a person submits the invite form.
- **The step** is `ensureSignedIn()` / `saveDisplayName()` in `src/lib/auth/identity.ts`, used by the `saveMyName()` write:
  1. Check the name (`src/lib/displayName.ts`). The database applies the same rules:
     - Whitespace is trimmed from both ends: tabs, newlines, Unicode spaces and zero-width spaces (`NAME_TRIM_CHARS`). A trigger in migration `20261212020000` uses the same set, character for character, so names arriving through the API or `join_trip()` are trimmed too.
     - What's left must be 1 to 50 characters, counted as code points (an emoji counts once).
     - Name fields accept up to 200 UTF-16 units as typed (`DISPLAY_NAME_INPUT_MAX`), so `maxLength` never blocks a valid name.
  2. Reuse the session if there is one. Sign in anonymously only if there's no session and no error, or Auth says the old session is definitely over. **Any other error fails closed**: "couldn't check" is reported, and no account is made.
  3. Insert the profile. If it exists, update the name.
- **One account per device.**
  - An existing session is always reused; it lives in cookies, so every tab shares it.
  - Overlapping calls in one tab share one in-flight sign-in.
  - Buttons ignore repeat taps while saving (`useMutation`).
  - Across tabs, a lock makes the second tab wait and then find the first tab's session (`src/lib/auth/locks.ts`):

    | The browser has | Lock | Guarantee |
    | --- | --- | --- |
    | Web Locks (every current browser, in a secure context: HTTPS or `localhost`) | `navigator.locks` | A real mutex across tabs |
    | No Web Locks (an old browser, or plain http on a LAN address in development) | A lease in `localStorage`: write a claim, pause, read it back; claims expire after 10 s | Best effort. Two tabs could both win only if one stalled between reading the slot and writing it, which are back-to-back synchronous calls |
    | Neither (storage blocked) | None | Only tabs acting within the same moment can each make an account. The extra one is left unused, since the tabs share one cookie session |
- **Who's signed in, on the server:** `getCurrentUser()` → `readCurrentUser()` in `src/lib/auth/supabase.ts`. It verifies the session (`auth.getClaims()`), then reads your profile. It returns null for a visitor, a session Auth no longer accepts, or an account with no name yet. Trip pages use `requireCurrentUser()`, which sends a visitor home.
- **Expired sessions** are refreshed by the proxy on every request, so reloading or reopening the app keeps you signed in while the refresh token is valid.
- **If the refresh token is refused** (revoked, or used up), that anonymous identity is gone. You're a visitor again, and your next action creates a new account. Linking an email (US-06, #71) is how an account will survive this and move between devices.
- **Revocation isn't instant.** `getClaims()` checks the access token:
  - With asymmetric signing keys, it verifies the token locally and doesn't ask Auth whether the session was revoked.
  - With legacy symmetric keys, it asks Auth.
  - The database (PostgREST) accepts any unexpired, correctly signed token.

  So after a sign-out on another device, or a session deleted on the server, the app and the database may keep treating the user as signed in until the access token expires (the project's JWT expiry; 1 hour by default) and the refresh is refused. A shorter JWT expiry shortens that window. The integration tests check that revocation takes effect at the next refresh, not before.
- **Signed out versus can't tell** (`src/lib/auth/errors.ts`):
  - Only a definite answer counts as signed out: the library has no session, the token fails verification, or Auth refuses with an explicit code (`SESSION_INVALID_CODES`: `session_not_found`, `session_expired`, `refresh_token_not_found`, `refresh_token_already_used`, `user_not_found`, `bad_jwt`, and `validation_failed`). `validation_failed` is how Auth's refresh endpoint refuses a malformed refresh token; in these calls the stored token is the only thing Auth validates. An HTTP status on its own never counts: a 400 or 403 for another reason (a ban, a hook failing) fails closed.
  - The cost of failing closed: if Auth ever answers a stored session with an error not on that list, the person sees the error page, with a retry, until it clears. They aren't silently given a second account.
  - If Auth can't be reached, it's rate-limiting, or it fails, reads throw `AuthUnavailableError` (the error page offers a retry), and sign-in returns `unavailable` or `rate_limited`.
  - An outage never looks like "signed out", which would make the next action create a second account.
- **Profiles are private.** You can read your own profile and those of people you share a trip with. You can create only your own, change only its name (column grants, migration `20261212020000`), and delete none. `join_trip()` creates your profile when you first join. It preserves an existing display name.
- **Tests, and what they don't cover:**
  - Unit tests (`identity.test.ts`, `locks.test.ts`) use fakes: a fake Auth for the shared session, and a fake lock or shared fake storage for tabs.
  - Integration tests (`tests/integration/auth-lifecycle.test.ts`) use real local Auth and Postgres through `@supabase/ssr` cookie jars. Their "tabs" are two clients on one jar with an in-process lock.
  - Browser suites exercise independent sessions and anonymous joining. Cross-tab lock and fallback lease races rely on simulated-tab tests. A maintained CI browser gate remains in #74.
- **Abuse:** Local anonymous sign-in limits are configured in `supabase/config.toml` for development and tests. The hosted projects have their own limits under Authentication → Rate limits. A CAPTCHA can be added there if anonymous sign-ups are abused.

### Trip creation and retrieval

- The form validates and normalizes the trip before triggering sign-in. It uses browser language preferences for the initial currency and falls back to USD. The user can select any supported currency.
- A valid profile is required for a trip insert, through the API or the app. The database enforces the trimmed name, its 100-code-point limit, supported currencies, and date ordering. The migration validates each new check against existing rows. If a legacy row fails, it reports the affected constraint and preserves the row. The unvalidated check still protects new inserts and updates.
- The form stays editable until the create request is about to be sent. Session storage keeps the exact submitted payload, request UUID, and original profile ID. Retry requires that profile, even after reload. If the session is lost, the user can abandon the saved request and start a blank draft. Abandonment clears local recovery state and preserves any trip already created.
- The trip UUID is the request key. The narrowly scoped create RPC takes the creator from the authenticated session and checks the expected creator on app requests. It checks the fingerprint in a private table with no API grants. The existing trip RLS and organizer trigger still govern access and membership. Exact replay recovers the trip even after edits, and a different payload returns a conflict.
- Destination edge whitespace is removed with the same set used for trip names, an empty value is stored as null, and a destination can contain up to 120 Unicode code points.
- My trips is scoped to the current user's membership, including left members, and uses confirmed settlements with the shared balance engine. Summary reads run in batches of four trips. [Issue #114](https://github.com/Folariin/trip-planner/issues/114) tracks benchmarking a database-side read model. List reads page each collection independently in a unique order using PostgREST's exact count. To-many relationships are fetched separately, so an embedded collection cannot hit a hidden row cap. Failed or inconsistent pages fail the read. Expense shares must reconcile to each expense amount before the engine uses them. Direct trip-table grants exclude the invitation code. The People page resolves the credential through an active-member RPC, including for members who can otherwise read the trip.

### Trip editing

Active members can edit name, destination, dates and currency from People through `update_trip()`. The API no longer grants direct trip updates or deletion. The database binds requests to the signed-in actor, validates fields, checks the expected metadata revision and stores an immutable receipt keyed by trip, actor and request UUID. An exact retry returns the same revision without applying another edit or emitting another activity event. A former member can recover a previously committed edit but cannot make a new one. A no-op can be recovered without adding an activity entry.

Currency changes require no current estimate, including a zero-cent estimate, no expense or settlement row and no recorded expense/settlement activity. Existing estimates keep their cents and block currency changes until removed. Historical activity keeps currency locked after a recorded expense is deleted. There is no conversion or reinterpretation of existing values. The editor takes the exclusive trip row lock before checking commitments. Itinerary and expense writers take a conflicting key-share lock first; the settlement writer takes an exclusive lock. If the currency change commits first, an expense creation or itinerary estimate entered under the old currency is rejected. The UI keeps nonmonetary fields and requires the user to clear and re-enter amounts in the new currency. If a commitment commits first, the currency change is rejected.

Date edits never update or delete itinerary rows. Plan remains able to display stored dates outside the edited range. Successful changed fields produce an actor-attributed `trip.updated` event containing field categories only. The trip subscription refreshes People, Plan, Money and Activity. A stale editor retains the draft and shows the current details before offering an explicit rebase. Uncertain saves can be retried after reload in the original tab with the original profile. Tab or storage loss can lose the recovery ID. See #117 for receipt retention.

### Invitations and joining

- An invitation code is a bearer credential. Share it with the intended group. PostgreSQL generates 16 random bytes for new trips and explicit organizer rotations. Existing 16-character codes keep working until an organizer rotates them. A nonstandard stored code stops the migration for review, leaving the link unchanged. API roles cannot set or select the credential column. The active-member share RPC is the only API read that returns it. The anonymous preview RPC requires an exact code and returns the trip name, destination, dates, and active display names. It has no trip or user IDs, roles, contact details, financial data, or itinerary. Opening a link creates no account. The route is marked noindex and uses a no-referrer policy.
- Only authenticated callers can join. The app reuses the identity flow and sends the expected caller ID. The RPC checks the code, creates a profile only if it is missing, and adds an ordinary membership or reactivates a left row. Repeated or concurrent requests preserve active roles and saved names and log only one event per transition. An invitation returns a former organizer to ordinary membership and preserves the original join timestamp and financial records.
- An active member opening a link goes directly to Plan. A new or returning member gets an authenticated Catch up summary if any items or expenses exist. Empty trips go to Plan. Members can skip the summary and revisit it from Plan. The same lookup can recover a committed join when the response is lost. Retrying uses the original session. When the database confirms that the Auth account is gone, the user can explicitly clear that local session and then choose whether to join again. Invite management and catch-up have separate gates. Organizer-controlled revocation is available from People and requires hosted verification before beta.

- Rotation requires the active organizer, expected actor, request UUID and displayed invitation revision. An exclusive trip lock orders changes against joins and role mutations. A join holding the shared lock first may finish; a fresh old-code join after rotation fails. A preview request already in progress can complete from its earlier snapshot. Existing trip, membership and ledger data stay in place.
- Exact rotation retries return the original revision only. The app refreshes the current credential and never reuses a cached replacement from a receipt. Only active members can read the code/revision together. The rotation event contains actor and generic action text, with no credential or fingerprint. Existing trip Realtime invalidates the sharing view.
- An expired-link screen checks a saved join via a receipt-only RPC. It compares actor, UUID and the original payload fingerprint, returns recorded membership context only and performs no membership writes. See the separate [former-member privacy proposal](FORMER_MEMBER_PRIVACY.md).

### Supabase clients and sessions

- `src/lib/supabase/client.ts` (browser) and `server.ts` (server components, actions, route handlers): both typed with the generated `Database` type, and both throw `ConfigError` rather than guess at missing settings.
- `src/lib/supabase/proxy.ts`: `refreshSession()` refreshes an expired session on every request in Supabase mode, and passes the new cookies to the page and back to the browser. When it does, it also copies `@supabase/ssr`'s `Cache-Control: no-store` headers onto the response, so a CDN can never serve one user's session to another.

### Database types

`src/lib/supabase/database.types.ts` is generated from the migrations by the pinned CLI (`npm run db:start`, then `npm run db:types`). Commit it with every schema change. CI regenerates it and fails if the committed file differs. The generated file is attached to the failed run as `database-types`.

### Writes and success effects

**Writes go through `useMutation()`** (`src/components/useMutation.ts`), which blocks repeat taps, shows errors, and on success applies the effect defined in `src/lib/api/effects.ts`: a message, an optional next route, and a data refresh. Receipt-based flows also preserve the original actor, request ID and payload for explicit recovery of an uncertain write.

**Screens don't do their own money maths.** Money derives balances and suggestions from the same confirmed ledger in `balances.ts`. Pending payments reduce the sender’s actionable suggestions through the shared engine. Payments in history show their pending, confirmed or cancelled state. Expense-paid and share totals exclude transfers, and confirmed transfers affect only net balance. Calculations include former members. Budgets come from `budget.ts`, and catch-up previews from `catchUp.ts`, all in integer cents.

| Route | Screen |
| --- | --- |
| `/` | My trips, with a countdown to the next one; your name (tap your avatar, or "Add your name") |
| `/trips/new` | Create a trip |
| `/join/[code]` | Invite link (in demo mode, try `/join/lisbon-demo`) |
| `/setup` | Why a page can't load data (misconfigured, or its feature isn't connected yet) |
| `/trips/[id]/plan` | Day picker and timeline: statuses, participants, estimates |
| `/trips/[id]/money` | What I owe, budget, everyone's balance, pending payments, costs |
| `/trips/[id]/activity` | Read-only, paged trip history |
| `/trips/[id]/people` | Invite sharing, members, organizer role changes and departure |
| `/trips/[id]/overview` | Dates, upcoming plan, forecasts and recorded spending |
| `/trips/[id]/catch-up` | Itinerary summary, recorded commitments and explicit enrollment using hypothetical split previews |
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
- `catchUpTotals(entries, selected)`: my total and the ids eligible for enrollment

Pass only **confirmed** settlements to `computeBalances()`; pass pending ones to `settleUpWithPending()` for suggestions, and show them separately.

## CI/CD

### `ci.yml`: runs on every PR and push to `main`
1. Install dependencies (`npm ci`) and check the Supabase CLI is pinned consistently (`npm run check:cli`)
2. Lint (ESLint), typecheck (`tsc --noEmit`), unit tests (Vitest), production build (`next build`)
3. Workflows and scripts: `shellcheck` and the script tests in `.github/scripts/tests/`, plus `actionlint` on the workflow files
4. Database, on a throwaway local Supabase stack (Postgres, Auth, PostgREST, gateway) started by the pinned CLI with every migration applied:
   - lint the database functions
   - pgTAP tests: permissions, money rules and the exact API privilege matrix (`supabase test db`)
   - **type drift:** regenerate `database.types.ts` and fail if the committed file differs
   - **integration tests** (`npm run test:integration`): sign in through Auth and use the API as the app will. They check what the anonymous role is denied, what RLS hides, direct writes refused, joining, money functions, and the proxy's session refresh with its no-store headers. They refuse to run against anything but localhost, so they can never touch the development or production projects.

### `db-migrate.yml`: applies migrations

| Trigger | Target | Does |
| --- | --- | --- |
| Every push to `main` | development, then production | Apply and verify each database, then release the verified app commit |
| Same-repository PR changing migrations or deployment automation | production | Read-only dry run |
| Manual dry run | chosen environment | Read-only dry run, including from a topic branch |
| Manual apply on `main` | development, or development followed by production | Require successful CI. Production selection also releases the app |

**GitHub runners have no IPv6**, and a project's direct database address is IPv6-only, so the CLI has to connect through the IPv4 connection pooler. `supabase link` looks up the pooler address with the access token, and silently skips it if the token isn't allowed to read it. The workflow checks right after `link`, and fails with an explanation if no pooler address was recorded.

Migration status is read with `supabase migration list --remote --output-format json`. In CLI 3.x, `-o json` is a different, legacy flag and still prints a text table. The script refuses anything but the expected JSON shape and never prints the raw output, which identifies the project. Its behaviour on each CLI 3.5.0 output format is tested in `.github/scripts/tests/` (run in CI).

The reusable `db-target.yml` job links the selected project and checks migration history before any push. It uses `supabase db push --remote --dry-run` for dry runs and `supabase db push --remote --yes` for applies with pending migrations. An apply checks history again, requires zero pending migrations, verifies the project's health and anonymous sign-ins, and runs the read-only trip constraint audit. A single workflow-level queue serializes all hosted applies and app releases. Dry runs are read-only and use separate groups.

### `verify-infra.yml`: checks a project's setup (read-only)

The trip constraint audit counts legacy violations and reports any unvalidated trip checks. It runs a read-only query on the linked target and records counts only. The local Supabase Auth rate limit allows 300 anonymous sign-ins per hour from the loopback test runner. Hosted Auth settings are managed independently.

Run it manually for either environment (it also runs on PRs that change it). It checks:
- the settings above are present and point at the right environment
- the access token can read the project, its connection pooler config and its auth config. Supabase reports each one it can't read, with its error message
- the project is running (free projects pause after a week of inactivity)
- anonymous sign-ins are on and sign-ups aren't disabled; it also reports whether CAPTCHA is on
- every migration in the repo has been applied

It reads the Management API with the access token and prints only named, non-secret fields. The auth config contains provider and SMTP secrets, so it's never printed whole. It can't check Vercel's settings; see below.

### Supabase CLI version

The CLI is pinned to one exact version (currently **3.5.0**) in `package.json`, `package-lock.json` and every workflow's `SUPABASE_CLI_VERSION`. `npm run check:cli` fails CI if they disagree. Dependabot is told not to bump it, because upgrades need checking by hand. To upgrade:
1. Read the CLI's release notes for changes to `link`, `migration list`, `db push`, `db start`, `db lint`, `test db` and `gen types`. 3.0 changed the default target to local, renamed `--linked` to `--remote`, and started requiring `--yes` for hosted changes.
2. Update `package.json` and the lockfile (`npm install -D -E supabase@X.Y.Z`) and every `SUPABASE_CLI_VERSION`.
3. On the PR, check that the database job and the production dry run pass, then run *Verify infrastructure*.

### Vercel: app deploys
Vercel’s Git integration builds previews. The branch rule in [vercel.json](../vercel.json) disables Git-triggered deployments of main. The release workflow checks successful push CI for the exact current SHA, then serializes development verification, production verification, and app release in one queue. It builds on Vercel without assigning production domains and checks the current SHA and CI again before promotion. Read-only dry runs use separate concurrency groups.

Follow the [release setup and recovery runbook](RELEASE.md) before merging the workflow. Previously deployed application code must stay compatible with migrations until the new build is serving traffic.

### Secrets and settings

GitHub (Settings → Environments → `production` / `development`): see [Environments](#environments).

| Setting | Where to find it |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Supabase dashboard → Account → Access tokens |
| `SUPABASE_PROJECT_REF` | Project settings → General → Project ID |
| `SUPABASE_DB_PASSWORD` | The database password you set when creating the project |

Vercel (Project → Settings → Environment variables). Use different values per Vercel environment:

| Variable | Production | Preview and Development |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | production project URL | development project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the older `NEXT_PUBLIC_SUPABASE_ANON_KEY`) | production key | development key |
| `NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF` | production project ref | production project ref (the same value, so previews can recognise and refuse it) |
| `NEXT_PUBLIC_DATA_SOURCE` | unset (Supabase), or `demo` until the Supabase reads exist | same |

`NEXT_PUBLIC_VERCEL_ENV` comes from Vercel itself; keep "Automatically expose System Environment Variables" on. The URL, key and production ref are public by design; Row Level Security and the grants protect the data. Never put a service role or secret key in Vercel or in the app: the build fails if one is in a `NEXT_PUBLIC_*` variable. If both keys are set, the publishable key wins.

## Cost

Everything above fits in the free tiers of GitHub, Vercel and Supabase. Note that free Supabase projects pause after a week of no activity; just restore it from the dashboard.

### Realtime trip invalidation (PR H)

The shared trip layout keeps one subscription for the trip and signed-in identity as the member moves between tabs. It listens for committed activity INSERTs for active members and minimal viewer-specific access and finance signals. The SELECT policies are evaluated for each event. A role transition reloads the document so the prior route cache is discarded. The app publishes no raw item, membership or financial table changes. The migration checks that no unrelated tables remain in the publication before setting it to insert-only. This also prevents activity cascade deletes from sending IDs through the unfiltered DELETE path.

The WAL reader emits empty unauthorized envelopes before it checks RLS when a subscriber lacks primary-key SELECT. An anonymous client could count these envelopes with an unfiltered subscription. A column grant on activity.id lets Realtime reach the RLS check while a restrictive policy denies every anonymous row. The app grants no other activity columns or writes to anon.

The channel requests Postgres Changes readiness before reporting that updates are connected. A Phoenix channel join alone can precede installation of the WAL subscription. The SDK propagates token refreshes and rejoins transport failures. An offline browser retires its previous channel. Returning online starts a fresh subscription and the indicator stays reconnecting until Postgres Changes confirms readiness. A signed-in identity change fences callbacks and removes the old channel before a reload. Terminally closed channels are recreated during recovery checks at most once per 30 seconds. Demo mode opens no channel.

Notifications invalidate the server-rendered data. They are neither a source of financial state nor a durable replay log. A fixed 250 ms window coalesces refreshes without starving continuous traffic. Initial subscription, reconnect, focus, visibility, going online and a 30-second visible/online reconciliation cover missed or unlogged changes. Refreshes preserve mounted Plan editor state and pending mutation recovery. Stale edits still use the write RPC revision check. Unlogged changes such as profile renames are picked up by reconciliation.

The 30-second fallback stays enabled for visible, online trip tabs, including healthy connections. An idle tab can therefore request two server refreshes per minute, with the associated trip reads and rendering work. Review usage and database load once all relevant writes reliably emit invalidations, then evaluate a less frequent or connection-dependent fallback. [Issue #121](https://github.com/Folariin/trip-planner/issues/121)

After each environment receives the migration and matching application build, verify hosted Realtime with two independent authenticated sessions. Confirm the receiver observes committed itinerary and participation updates via WebSocket before the reconciliation timer, verify reconnect and missed-update recovery, and confirm a signed-out or unrelated subscriber receives no trip events. Record this evidence separately from migration dry runs and local acceptance.

### Recording actual expenses (PR I)

Active members record linked and standalone costs through the typed expense API. The form defaults the payer to the viewer and uses the current item's effective participants, or all active members for a standalone cost. Nobody starts with an empty selection. The selected roster is an explicit financial choice, and later participation changes leave stored shares alone.

The database authenticates the rendered actor, locks membership and the linked item, and checks payer and participant eligibility within the trip. It computes shares via equal_shares() in membership join order with the user ID as a tie breaker, the same order used for the client preview. The existing constraints still verify the integer-cent total. Expense, shares, request receipt and expense.created activity commit together. The old caller-supplied shares signature and deferred expense mutation grants are closed to API callers.

Session storage keeps unresolved requests bound to the original profile and trip. Retrying the same request ID and normalized payload returns the original ID, including after a payer leaves or an item is deleted. A changed payload conflicts. Only an active member can retry. A dismissed request may already have saved a cost, so the recovery screen points to Money. Receipts live with the trip. Linked actual expenses replace the item estimate in the forecast, and the existing activity subscription refreshes other open trip views.

Money displays a recovery link for an unresolved expense belonging to the current trip and signed-in profile. Opening it leaves the original request untouched until the user retries or dismisses it. The cost form uses the same trip invalidation subscription as the trip tabs. A roster refresh keeps the selected member IDs and payer intact. If any become ineligible, saving is blocked until the user explicitly reviews the remaining split and chooses a new payer if needed. The RPC still validates eligibility transactionally if membership changes before the refresh reaches the form.

Expense creation, correction and deletion shipped together in PR #126. The release pipeline verifies both databases before promoting the exact CI-passed application commit.

Expense recovery is scoped to the trip, signed-in profile and current tab's sessionStorage. A reload normally retains it. Closing the tab or losing browser storage can lose the request ID even when the write committed. Check Money before recording again after an uncertain result. A new request ID can record a second logical expense. Cross-tab persistence would require a design for request ownership, concurrent writers and explicit abandonment. [Issue #117](https://github.com/Folariin/trip-planner/issues/117) tracks safe database receipt retention.

### Custom splits and expense corrections (PR J)

Equal is the default. Custom shares are exact integer cents, and an explicitly selected participant can have a zero-cent share. The form shows allocated and remaining amounts. PostgreSQL independently validates the selection, amount and total. The request fingerprint includes the operation, target revision and canonical custom shares. Equal creation retains the original fingerprint to recover earlier PR I requests.

Only active members can write. The current payer, original recorder or active organizer can edit or delete. Corrections preserve the original creator, the linked itinerary item and recorded settlements. A former payer can stay on their original expense. A correction with former recipients requires a custom split that keeps every former recipient's recorded share exact, including zero. New payers and recipients must be active. Only the active current payer or an active organizer can reassign the payer. Deleting an expense involving a former payer or former recipient requires an active organizer and an explicit confirmation explaining the effect on former members’ balances. PostgreSQL requires that acknowledgement even if membership changed while the confirmation was open. Deletion removes the full expense and its balance impact.

Writes lock the trip and membership before a linked item on creation or the expense on an edit or deletion. Edits and deletes check the expense revision, then write the expense, receipt, shares and activity within one transaction. Receipts outlive expense deletion. RSC updates from Realtime show the current version without replacing form drafts. A stale draft can be explicitly approved against the newer version. Pending requests stay scoped to the original session storage, trip and profile.

### Financial corrections and entered currency

Expense corrections keep recorded share rows and their exact cents when amount, split method, participant set and any explicit custom allocations are unchanged. This includes allocations whose remainder order came from enrollment or removal and unchanged equal shares with former members. For a real split change, former members’ exact shares still require custom allocations and cannot be dropped or reduced. Corrections preserve settlement rows and their statuses.

| Active role | General correction | Remove a participant or zero an existing positive share | Reassign payer | Delete cost |
| --- | --- | --- | --- | --- |
| Organizer | Yes, subject to former-share rules | Yes, subject to former-share rules | Yes | Yes, with explicit acknowledgement for a former payer/share |
| Current active payer | Yes, subject to former-share rules | Yes, subject to former-share rules | Yes | Only when no former payer/share is involved |
| Original active recorder who is neither | Yes, with restrictions on changes to existing participants | No | No | Existing authorization for costs involving only active members |
| Ordinary active member or former member | No general correction | No | No | No |

Dedicated equal-split removal still requires the active payer or organizer. Former members retain ledger reads and authorized settlement actions. The migration does not change the scope of deleting an entire expense, which remains a distinct confirmed operation.

Expense creation and monetary itinerary writes check the original draft currency under the shared trip lock. Currency edits use an exclusive lock on that row. Existing committed receipts are checked first and keep their original payload hashing, so pre-migration attempts can still resolve. Fresh requests from cached clients without an expected currency fail closed. Exact retries never reinterpret committed amounts. Settlement recordings already depend on a recorded ledger, which locks currency.

Plan shows an item’s current estimate alongside recorded costs so far. Money and Overview show group recorded spending and personal recorded shares separately from forecasts. Forecasts include actual recorded costs plus estimates for planned/booked items without any linked expense. A deposit replaces that item's estimate in the total, and the app has no signal for remaining expected payments on the item. The forecast therefore makes no claim that an item is fully paid. The old spending percentage compared recorded costs with a moving forecast; it is omitted until a stable denominator is agreed.

Limits are in integer cents. An actual expense accepts 1 through 99,999,999 cents, each custom share accepts 0 through 99,999,999 cents and the shares must sum exactly to the expense, and a known estimate can be 0 through 999,999,999,999 cents. A missing estimate remains null.

### Settlement records (PR L)

Payments represent transfers made outside the app. A current or former trip member can record their own repayment against a confirmed debt to a current or former member with outstanding credit. Recording checks both balances and their pending reservations under the trip lock, and an identical pending payment requires resolution before another is recorded. Different partial amounts are supported within the available balance. The recipient alone confirms receipt. Either party can cancel while pending, and cancellation preserves the record. An organizer has the same permissions as any involved party.

Settlement writes take the trip row lock before inspecting the ledger. This serializes payment state changes and orders them against expense writes that take a shared lock on the same trip row. Confirmation records receipt of the original transfer even if later expense corrections changed the balances. Settlement changes and activity events commit together. API clients call the actor-bound writer. The older settlement functions remain revoked. Enrollment has its own guarded writer.

Request receipts bind a mutation to its trip, original profile, UUID and exact payload. The browser keeps unresolved requests in that tab’s session storage and retries the exact request. Tab or storage loss can lose the recovery ID, so check history before recording again. The receipt retention follow-up applies to payment receipts too.

### Catch-up reads and previews

Catch up uses the same authorized itinerary, expense and settlement reads as the trip tabs, with Realtime refresh. Existing expense shares, including zero-cent shares and former-member obligations, stay authoritative. Everyone follows the active roster. Selected attendance and Nobody are distinct. A linked recorded share independently brings an item into the personal Plan filter.

Eligible equal splits use the shared cent splitter. Preview remainder priority starts with existing larger shares, uses member IDs to break ties, and places the new member last. Splits with a former participant are excluded from this preview to preserve recorded shares. The estimates and previews are displayed separately from actual expenses. Members explicitly confirm enrollment from these previews. Authorized payer and organizer undo uses the Money notice workflow.


### Equal expense enrollment and undo (PR N)

Catch up supports selecting up to twenty eligible equal expenses. The selection is one transaction. Every expected expense revision and cent preview must match the database, or the whole selection rolls back. No trip join or itinerary attendance action changes financial shares. Enrollment always targets the original active actor. Only the active payer or organizer may remove an active participant, and an equal split cannot be reduced to zero participants. Any former share prevents changing the equal split through this workflow. The expense management flow remains available for eligible custom corrections with former shares held fixed.

The writer takes the same trip and roster locks as expense management and locks expenses in UUID order. Settlement writes take the exclusive trip lock. The original amount, payer, creator, item, itinerary participation and settlement records stay intact. Both preview and database use largest existing share first, UUID for ties, and append the joining member last. The database also rejects any enrollment that increases an existing share. Every accepted change increments the revision.

Request receipts are keyed by trip, actor and request UUID. The receipt, share changes and structured activity records commit together. Exact retries return the original count without creating new activity. Conflicting request reuse is rejected. Browser recovery uses the original tab’s session storage. A former member can see their recorded history and recover an already committed request without making a new mutation.

Money shows up to thirty recent share notices relevant to the payer or an active organizer. Each records the actor and affected member, the expense and its new revision, and before and after shares. Realtime invalidates the existing trip views when an event commits. A join notice links to undo only while its revision is current. Undo previews a new removal and is subject to the same authorization and revision checks. The legacy join and remove RPCs stay revoked. The general Activity tab also preserves the historical event. Out-of-app delivery and read receipts remain outside this flow.


### Departure, handover and rejoining (PR O)

People shows recorded shares, amounts paid, confirmed net balance and pending payment count before departure. Departure marks the existing membership left and removes explicit attendance. Everyone is computed with the active roster. Expenses, shares and settlements are untouched. Former members can read their departure summary, related costs and party-specific settlements, and settle their balances. Payers see expense-specific departure notices in Money, and the structured activity also identifies the departing actor. Former shares remain protected by expense correction and enrollment rules.

Departure and organizer changes use an exclusive trip row lock. Invitations take the shared trip lock, expense writers take a key-share lock, participation takes a no-key-update lock, and settlements also take the exclusive lock. The membership writer checks the actor and current target revision under that lock. It requires another active organizer before departure or demotion of an organizer. Legacy leave and role RPC execution remains revoked.

The same transaction saves the actor-bound request receipt, membership revision, attendance cleanup and activity. Exact retries recover the original outcome even after a later rejoin. Rejoining through an invitation reactivates the existing row as an ordinary member with the original joined date. It does not restore explicit attendance or create expense shares. Browser invitation attempts preserve the profile, request UUID and submitted name. Existing invitation clients can omit the receipt UUID. Receipt recovery uses the current tab’s session storage.

### Activity feed (PR P)

The Activity tab uses the existing trip layout and its single activity INSERT subscription. The server reads authorized trip events newest first by the immutable pair `(created_at, id)`. Older pages use that pair as an exclusive cursor and show the current live head separately. New events do not shift the older page boundary. Reads fetch at most 21 event rows at a time. A bounded probe keeps pagination correct if PostgREST caps the response. Names come from the trip roster in one read, including former members.

Activity RLS permits active members only. Former members use their own departure summary and viewer-scoped financial projections. See [former-member privacy](FORMER_MEMBER_PRIVACY.md). Clients cannot write these events. The feed renders plain text from recorded action names and summaries. Creation uses the trip’s stored creator and timestamp when no creation event exists. The synthetic key sorts after recorded rows at an identical timestamp and can anchor an older page. A missing historical title or deleted reference does not cause a lookup or invented detail. Labels use current display names where available. Relative times include an accessible absolute timestamp in UTC.

Recorded split snapshots show before and after values where present. Departure events show the preserved share at departure. Payment events describe a historical pending, confirmed or cancelled record. Balances and the Money notices keep their existing read models and guarded undo. The feed is historical and never participates in financial calculations.

The [beta acceptance runbook](BETA_ACCEPTANCE.md) lists receipt families, recovery limits and the measurements required before retention or Realtime tuning.
