# Features

Features are grouped by release. **MVP** is what's needed to plan one real trip with friends. Everything else waits until the MVP has been used on a trip.

## MVP

### Trips
- Create a trip: name, destination, start and end date, currency
- Edit or delete a trip (organizer only for delete)
- See a list of all my trips

### Joining
- Every trip has an invite link
- Opening the link asks only for a display name, then you're in (anonymous account behind the scenes)
- Organizer can reset the invite link if it leaks
- Members list showing who has joined and when

### Itinerary
- Add items of type **stay**, **activity**, **transport**, **food** or **other**
- Each item has a title, day and optional time, location, link and notes
- Items are grouped by day, with undated items in an "Unscheduled" section
- Anyone in the trip can add, edit or delete items
- Each item shows who added it

### Costs
- Any item can have a cost, a payer and a list of people it applies to
- Expenses that aren't itinerary items (groceries, gas) can be added on their own
- Split equally (default) or by custom amounts
- All amounts stored in cents in the trip's currency

### Balances and settling up
- Per-person view: total paid, total share, net balance
- "Settle up" list: the fewest payments needed to square everyone (e.g. *Sam pays Alex $42.50*)
- Mark a payment as done

### Late joiners
- When someone joins after costs exist, they see a "Catch up" screen
- The organizer (or the new member) picks which existing items now include them
- Shares and balances update right away for everyone
- A "What applies to me" filter on the itinerary

### Live updates
- Changes by other members show up without refreshing
- Activity feed: *"Sam added Dinner at Luigi's · 2 min ago"*

## Later (after the first real trip)

- **Ideas and voting:** anyone drops a link or idea; the group votes; winners move into the itinerary
- **Claimable tasks:** "Book the car", "Find a place to stay", each with an owner
- **Paste a link:** pull title, image and price from an Airbnb or booking link
- **Capacity limits:** warn when the group is bigger than a booking allows
- **Leaving a trip:** handle someone dropping out, including what they already paid
- **Multiple currencies** with exchange rates
- **Map view** of itinerary items
- **Installable app (PWA)** with offline viewing
- **Receipt photos** on expenses
- **Push or email notifications**

## Not planned

- Booking flights or hotels in the app
- Built-in group chat (your existing chat already does this)
- Public trip guides or social features
