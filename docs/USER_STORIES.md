# User stories

Each story has an ID used in [DEV_TASKS.md](DEV_TASKS.md) and in GitHub issues.

**People**
- **Organizer:** the person who creates the trip
- **Member:** anyone who has joined the trip
- **Late joiner:** someone who joins after plans and costs already exist

---

## Trips

### US-01 Create a trip
As an **organizer**, I want to create a trip with a name, destination and dates, so that my friends have one place to plan it.

- [ ] I can enter name (required), destination, start date, end date and currency (default from my locale)
- [ ] End date can't be before start date
- [ ] After creating, I land on the trip page and I'm listed as organizer
- [ ] The trip appears in my trips list

### US-02 See my trips
As a **member**, I want to see all trips I'm part of, so that I can jump into the one I need.

- [ ] Trips are sorted with upcoming first, then past
- [ ] Each shows name, dates and number of members

---

## Joining

### US-03 Invite friends with a link
As an **organizer**, I want to copy an invite link, so that I can paste it in our group chat.

- [ ] The trip page has a "Copy invite link" button
- [ ] The link contains a random code, not the trip ID

### US-04 Join without signing up
As a **friend** who got the link, I want to join by entering just my name, so that I don't have to create an account.

- [ ] Opening the link shows the trip name and who has already joined
- [ ] I enter a display name and tap Join
- [ ] I'm signed in anonymously and added as a member
- [ ] If I'm already a member, the link just opens the trip

### US-05 Reset the invite link
As an **organizer**, I want to reset the invite link, so that people I didn't invite can't join.

- [ ] Resetting makes the old link stop working
- [ ] Existing members aren't affected

### US-06 Keep my account
As a **member** who joined anonymously, I want to add an email later, so that I don't lose my trips if I switch phones.

- [ ] I can link an email from my profile
- [ ] My memberships stay the same after linking

---

## Itinerary

### US-07 Add an itinerary item
As a **member**, I want to add a stay, activity, transport or food item, so that everyone can see the plan.

- [ ] Title and type are required; day, time, location, link and notes are optional
- [ ] The item shows who added it
- [ ] Other members see it appear without refreshing

### US-08 See the plan by day
As a **member**, I want to see items grouped by day, so that I know what's happening when.

- [ ] Days run from trip start to end, sorted by time within each day
- [ ] Items with no day appear under "Unscheduled"

### US-09 Edit or delete an item
As a **member**, I want to fix or remove items, so that the plan stays correct.

- [ ] Any member can edit or delete any item
- [ ] Deleting an item that has a cost asks for confirmation and removes the cost too
- [ ] The change appears in the activity feed

---

## Costs

### US-10 Add a cost
As a **member**, I want to add a cost to an item, saying who paid and who it's for, so that we can split it fairly.

- [ ] Amount is entered in the trip currency and stored in cents
- [ ] Payer defaults to me
- [ ] "Split between" defaults to everyone currently in the trip
- [ ] Split is equal by default; remainders of a cent are spread so shares always add up to the total

### US-11 Custom split
As a **member**, I want to set exact amounts per person, so that uneven costs are handled.

- [ ] I can switch to "custom amounts"
- [ ] I can't save unless the amounts add up to the total

### US-12 Standalone expense
As a **member**, I want to log a cost that isn't on the itinerary (groceries, gas), so that it's included in balances.

- [ ] Expenses have a title, amount, payer and participants, with no day needed

---

## Balances

### US-13 See balances
As a **member**, I want to see what each person has paid and owes, so that I know where I stand.

- [ ] Each member shows: paid, share, and net (positive = is owed, negative = owes)
- [ ] All nets add up to zero

### US-14 Settle up
As a **member**, I want a short list of who should pay whom, so that we can settle with as few payments as possible.

- [ ] The list uses the fewest payments the app can find
- [ ] I can mark a payment as done, and balances update

---

## Late joiners

### US-15 Catch up after joining
As a **late joiner**, I want a summary of what's been planned and what applies to me, so that I don't need anyone to explain it.

- [ ] After joining a trip that already has items, I see a "Catch up" screen
- [ ] It shows the number of items, upcoming days and the total I currently owe

### US-16 Include a late joiner in existing costs
As an **organizer or the late joiner**, I want to choose which existing costs now include the new person, so that shares are recalculated fairly.

- [ ] I see a checklist of existing costs, each showing the current split
- [ ] Ticking an item adds the person to it; equal splits recalculate automatically
- [ ] Items with custom splits are flagged for manual editing instead
- [ ] Everyone's balances update

### US-17 What applies to me
As a **member**, I want to filter the itinerary to the things I'm part of, so that I can see my own plan.

- [ ] A toggle shows only items where I'm a participant, plus items with no cost

---

## Activity

### US-18 Activity feed
As a **member**, I want to see recent changes, so that I know what changed since I last looked.

- [ ] Feed shows who did what and when, newest first
- [ ] Covers joins, item add/edit/delete, cost changes and payments
