# Features

Trip Planner is a **trip planner first and an expense tracker second.** It should be useful through the whole trip:

- **Before:** plan activities, sort out where to stay, invite friends, and see what the trip will cost.
- **During:** check the plan, change it, and record what people pay.
- **After:** settle up and keep the trip's history.

Features are grouped by milestone (see [DEV_TASKS.md](DEV_TASKS.md)). **MVP** is everything up to Milestone 5: enough to plan and run one real trip with friends.

## MVP

### App shell (M1)
- Mobile-first layout: most people open the app from an invite link on their phone
- Navigation between a trip's Plan, Money and People
- Shared components, plus loading, empty and error states

### Trips (M1)
- Create a trip: name, destination, start and end date, currency
- Edit trip details as plans change (any member)
- Delete a trip, with confirmation (organizer only)
- See a list of all my trips

### Joining (M1)
- Every trip has an invite link
- Opening the link asks only for a display name, then you're in (anonymous account behind the scenes)
- Link an email later so you don't lose your trips
- Organizer can reset the invite link if it leaks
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
- The payer, whoever added it, or the organizer can correct or delete an expense
- Deleting an itinerary item never deletes money that was paid: the expense stays, unlinked

### Balances and settling up (M3)
- Per-person view: total paid, total share, net balance
- "Settle up" list: a short, deterministic list that clears outstanding balances
- The person paying records a payment; the person receiving it confirms it
- Unconfirmed payments are shown as pending and can be cancelled

### Late joiners (M4)
- After joining a trip that already has plans, a "Catch up" screen shows what's booked, planned and proposed
- The late joiner picks which existing costs they're part of and sees their share before confirming
- Adding yourself to a cost only lowers everyone else's share, so no approval is needed
- The payer is told and can undo it; only the payer or organizer can take someone out of a cost
- Costs with a custom split can't be self-joined; the payer adjusts them
- "What applies to me" view of the itinerary and my costs

### Leaving a trip (M4)
- A member can leave; they're marked as left, not deleted
- Their payments and shares stay, so balances still add up and they can still settle up
- They're taken off items they were taking part in
- The only organizer must hand over the role before leaving

### Activity feed (M4)
- *"Sam added Dinner at Luigi's · 2 min ago"*, *"Kim joined Alfama apartment"*
- Covers joins, leaves, item changes, expense changes and payments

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
