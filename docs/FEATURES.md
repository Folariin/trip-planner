# Features

Trip Planner is a **trip planner first and an expense tracker second.** It should be useful through the whole trip:

- **Before:** plan activities, sort out where to stay, invite friends, and see what the trip will cost.
- **During:** check the plan, change it, and record what people pay.
- **After:** settle up and keep the trip's history.

Features are grouped by milestone. See [dev tasks](DEV_TASKS.md) and [beta readiness](BETA_READINESS.md) for planned work and release gates.

## MVP

### App shell (M1)
- Mobile-first layout: most people open the app from an invite link on their phone
- Navigation between Overview, Plan, Money, People and Activity
- Shared components, plus loading, empty and error states

### Trips (M1)
- Create a trip: name, destination, start and end date, currency
- Active members edit trip details from People. Currency is guarded by financial history and current estimates; dates preserve itinerary items.
- Planned: organizer deletion workflow with explicit confirmation. Direct API deletion is disabled.
- See a list of all my trips

### Joining (M1)
- Every trip has an invite link
- Opening the link asks only for a display name, then you're in (anonymous account behind the scenes)
- Planned: email linking to retain your account across devices
- Active members can share a bearer invitation. Anyone with the link can preview the allowed fields and join. Active organizers can confirm a reset in People, and previously shared links then stop working. Existing members keep access.
- Members list showing who has joined and when

### Itinerary (M2)
- Items of type **stay**, **activity**, **transport**, **food** or **other**
- Each item requires a title and type. Date, time, location, link, notes and estimated cost are optional.
- Each item has a status: **proposed** (an idea), **planned** (we're doing it) or **booked** (paid or reserved)
- Items are grouped by day, with undated items in an "Unscheduled" section
- Active members can add, edit or delete items. Former members can still read the itinerary.
- Items show who added them. Members can hide proposed items.

### Participation (M2)
- Say which activities you're taking part in ("I'm in" / "I'm out")
- Everyone is the default and includes all active members. A selected list can be empty, which means nobody is participating.
- Who takes part is separate from who pays: a free hike can have three participants and no cost

### Budget and estimates (M2)
- Any item can have an **estimated cost** before anyone has paid
- Trip overview: group forecast, personal forecasts, status counts, upcoming items and recorded spending. Balances stay in Money.
- Proposed items are shown separately and don't count until they're planned
- When an item gets a real expense, its actual cost replaces the estimate

### Live updates (M2)
- Changes by other members show up without refreshing

### Expenses (M3)
- Record what someone actually paid: amount, payer and who it's split between
- Link an expense to an item, or log it on its own (groceries, gas)
- Split equally (default) or by custom amounts
- The expense and its split are saved together, and shares always add up to the total
- Active payer, recorder or organizer can correct an expense. Only an active payer or organizer can reassign the payer. Former shares stay fixed, and deleting an expense with a former payer or share requires organizer confirmation.
- Deleting an itinerary item never deletes money that was paid: the expense stays, unlinked

### Balances and settling up (M3)
- Per-person view: total paid, total share, net balance
- "Settle up" list: a short, deterministic list that clears outstanding balances
- The person paying records a payment; the person receiving it confirms it
- Unconfirmed payments are shown as pending and can be cancelled

### Late joiners (M4)
- After joining or rejoining a trip with plans or expenses, a "Catch up" screen shows what's booked, planned and proposed
- The late joiner picks which existing costs they're part of and sees their share before confirming
- Adding yourself to a cost only lowers everyone else's share, so no approval is needed
- Money shows an in-app payer notice with guarded undo; only the payer or organizer can take someone out of a cost
- Costs with a custom split can't be self-joined; the payer adjusts them
- "What applies to me" view of the itinerary and my costs

### Leaving a trip (M4)
- A member can leave; they're marked as left, not deleted
- Their payments and shares stay, so balances still add up and they can still settle up
- Departure removes selected attendance and Everyone follows the active roster. Rejoining preserves the original membership and financial history without restoring selected attendance.
- Multiple active organizers are supported. The last one must promote someone before leaving or demoting.

### Activity feed (M4)
- *"Sam added Dinner at Luigi's · 2 min ago"*, *"Kim joined Alfama apartment"*
- Covers trip creation, membership and role changes, items and attendance, expense changes and payments. Active members can read the feed. Former members see only their departure summary and authorized financial updates.

## Later (after the first real trip)

- **Ideas and voting:** vote on proposed items
- **Claimable tasks:** "Book the car", "Find a place to stay", each with an owner
- **Paste a link:** pull title, image and price from a booking link
- **Capacity limits:** warn when the group is bigger than a booking allows
- **Multiple currencies** with exchange rates
- **Map view** of itinerary items
- **Installable app (PWA)** with offline viewing
- **Receipt photos** on expenses
- **Push or email notifications**

## Not planned

| Feature | Why not |
| --- | --- |
| Booking flights or hotels | A different product |
| In-app payments | Adds financial and legal complexity; people already use e-transfer or similar |
| Built-in group chat | The group chat you already have does this |
| AI-generated itineraries | Not needed for the core problem |
| Native mobile app | A responsive web app is enough |
| Public trip guides or social features | Not the problem we're solving |

See the [beta acceptance runbook](BETA_ACCEPTANCE.md) for device and controlled-pilot checks, including the handling of externally completed payments.
