# User stories

Each story has an ID used in [DEV_TASKS.md](DEV_TASKS.md) and in GitHub issues, and a milestone. Every feature in [FEATURES.md](FEATURES.md) is covered by at least one story, and every story by dev tasks and tests:

**FEATURES.md** (what the app does) → **User story** (who needs it and why) → **Acceptance criteria** (what must work) → **Dev tasks / issues** (how we build it) → **Tests** (how we know it works)

**People**
- **Organizer:** an active member with the organizer role. The creator starts as organizer, and the trip can have more than one.
- **Member:** anyone who has joined the trip
- **Late joiner:** someone who joins after plans and costs already exist
- **Payer:** the member who paid for a given expense

---

## Trips

### US-01 Create a trip
*Milestone 1*

As an **organizer**, I want to create a trip with a name, destination and dates, so that my friends have one place to plan it.

- [x] I can enter name (required), destination, start date, end date and currency (default from my locale)
- [x] End date can't be before start date
- [x] After creating, I land on People and am listed as organizer
- [x] The trip appears in my trips list

### US-02 See my trips
*Milestone 1*

As a **member**, I want to see all trips I'm part of, so that I can jump into the one I need.

- [x] Upcoming active trips appear before past and left trips
- [x] Each shows name, dates and number of members
- [x] Trips I've left appear under "Past" with a "You left" label

### US-26 Edit trip details
*Milestone 1*

As a **member**, I want to change the trip's name, destination or dates, so that the trip stays accurate as plans change.

- [x] Any active member can edit name, destination, dates and eligible currency from People. Former members retain read access.
- [x] Date changes preserve every itinerary item and its stored date. Items outside the new trip range remain discoverable in Plan.
- [x] Currency can change before estimates or recorded money exist. A zero-cent estimate still counts. Recorded financial activity keeps currency locked after deletion of a cost.
- [x] Changed fields and actor appear in Activity. Exact retries produce no duplicate event.

### US-27 Delete a trip
*Milestone 1*

As an **organizer**, I want to delete a trip with clear confirmation, so that it isn't removed by accident.

- [ ] Only the organizer sees "Delete trip"
- [ ] The confirmation says how many items, expenses and members will be removed
- [ ] If the trip has expenses, I must type the trip's name to confirm

Direct API deletion is disabled. The guarded product workflow remains deferred to #84/#92.

---

## Joining

### US-03 Invite friends with a link
*Milestone 1*

As an **organizer**, I want to copy an invite link, so that I can paste it in our group chat.

- [x] The trip page has a "Copy invite link" button
- [x] The link contains a random code, not the trip ID

### US-04 Join without signing up
*Milestone 1*

As a **friend** who got the link, I want to join by entering just my name, so that I don't have to create an account.

- [x] Opening the link shows the trip name and who has already joined
- [x] I enter a display name and tap Join
- [x] I'm signed in anonymously and added as a member
- [x] An active member goes to Plan. A new or returning member goes to Catch up if the trip has items or expenses and otherwise goes to Plan.

### US-05 Reset the invite link
*Milestone 1*

As an **organizer**, I want to reset the invite link, so that people I didn't invite can't join.

- [x] An active organizer confirms an invite reset in People. The old link stops previewing and accepting new joins.
- [x] Existing memberships and records remain intact. A committed join can be recovered with its original profile and request.


### US-06 Keep my account
*Milestone 1*

As a **member** who joined anonymously, I want to add an email later, so that I don't lose my trips if I switch phones.

- [ ] I can link an email from my profile
- [ ] My memberships stay the same after linking
- [ ] I'm reminded to link an email once I've added a cost or joined a second trip

---

## Planning

### US-07 Add an itinerary item
*Milestone 2*

As a **member**, I want to add a stay, activity, transport or food item, so that everyone can see the plan.

- [x] Title and type are required; day, time, location, link, notes and estimated cost are optional
- [x] New items start as **proposed** unless I pick planned or booked
- [x] The item shows who added it
- [x] Other members with the trip open see it appear without refreshing

### US-08 See the plan by day
*Milestone 2*

As a **member**, I want to see items grouped by day, so that I know what's happening when.

- [x] Days run from trip start to end, sorted by time within each day
- [x] Items with no day appear under "Unscheduled"
- [x] Each item shows its status, so proposed ideas look different from booked plans

### US-09 Edit or delete an item
*Milestone 2*

As a **member**, I want to fix or remove items, so that the plan stays correct.

- [x] Any active member can edit or delete any item
- [x] Deleting an item with a recorded expense keeps the expense as a standalone cost, and the confirmation says so
- [x] Deleting an item removes its participant list
- [x] The change appears in the activity feed

### US-20 Mark an item proposed, planned or booked
*Milestone 2*

As a **member**, I want to mark an item as proposed, planned or booked, so that everyone, especially late joiners, can tell ideas from decisions.

- [x] Every item shows one of: Proposed, Planned, Booked
- [x] Any active member can change the status
- [x] I can filter the plan to hide proposed items
- [x] Status changes appear in the activity feed

### US-21 Say which activities I'm doing
*Milestone 2*

As a **member**, I want to mark myself in or out of an activity, so that the group knows who's going, even when it's free.

- [x] Each item has "I'm in" / "I'm out"
- [x] Everyone mode includes all active members. An empty selected list shows "Nobody participating".
- [x] The item's creator and the organizer can add or remove anyone; others can only change themselves
- [x] Who takes part is separate from who pays

### US-17 What applies to me
*Milestone 4*

As a **member**, I want to filter the itinerary to the things I'm part of, so that I can see my own plan.

- [x] Shows Everyone items, selected items I participate in, and items with an expense share I already have
- [x] Shows my estimate where applicable and my actual share where a cost has been recorded

---

## Budget

### US-19 See what the trip will cost me
*Milestone 2*

As a **member**, I want to see my estimated total for the trip before anything is paid, so that I know if I can afford it.

- [x] Items can have an estimated total cost
- [x] My estimate is each planned or booked item's estimate split between its participants (or everyone)
- [x] Proposed items show separately as "if we do these too: +$X"
- [x] The numbers match `computeBudget()` in `src/lib/budget.ts`

### US-25 Tell estimates from actual payments
*Milestone 3*

As a **member**, I want to see which costs are estimates and which have actually been paid, so that I'm not confused about what's real.

- [x] Plan, Money, Overview and Catch up distinguish estimates, recorded costs and personal shares.
- [x] Recording an expense for an item replaces its estimate in forecast totals
- [x] The item shows its stored estimate beside the total recorded so far.

### US-28 Trip overview and budget
*Milestone 2 (estimates), Milestone 3 (actual costs)*

As a **member**, I want one screen that shows the whole trip and its budget, so that I can see where things stand at a glance.

- [x] Shows dates, members, next 3 items and counts of proposed, planned and booked items
- [x] Shows the group and personal forecasts, recorded group spending, personal shares, personal spending and confirmed balance.
- [ ] Define a stable denominator before adding a spending percentage. A live forecast that includes recorded costs is unsuitable.
- [ ] Each number links to the screen with the details

---

## Money

### US-10 Record a cost
*Milestone 3*

As a **member**, I want to record what someone paid, who paid it and who it's for, so that we can split it fairly.

- [x] Amount is entered in the trip currency and stored in cents
- [x] Payer defaults to me. The split starts with effective participants for a linked item, or all active members for standalone costs. Nobody starts with an empty selection.
- [x] Split is equal by default; leftover cents are spread so shares always add up to the total
- [x] The expense and its split are saved together with `create_expense()`; if anything fails, nothing is saved

### US-11 Custom split
*Milestone 3*

As a **member**, I want to set exact amounts per person, so that uneven costs are handled.

- [x] I can switch to "custom amounts"
- [x] I can't save unless the amounts add up to the total

### US-12 Standalone expense
*Milestone 3*

As a **member**, I want to log a cost that isn't on the itinerary (groceries, gas), so that it's included in balances.

- [x] Expenses have a title, amount, payer and who it's split between, with no item needed

### US-24 Correct an expense
*Milestone 3*

As the **payer, the person who added it, or the organizer**, I want to fix or delete a wrong expense, so that balances are right.

- [x] An eligible active payer, recorder or organizer can correct amount, title or split in one step. Only the current active payer or an active organizer can reassign the payer. Former shares remain fixed.
- [x] Other trip members, including former members, can read expenses. Deleting one involving a former payer or former share requires an active organizer and explicit acknowledgement.
- [x] Corrections and deletions appear in the activity feed with who made them

### US-13 See balances
*Milestone 3*

As a **member**, I want to see what each person has paid and owes, so that I know where I stand.

- [x] Each member shows: paid, share, and net (positive = is owed, negative = owes)
- [x] All nets add up to zero
- [x] Members who left still appear, marked "Left trip"

### US-14 Settle up
*Milestone 3*

As a **member**, I want a short list of who should pay whom, and a way to record payments, so that we can settle with as few payments as possible.

- [x] The list suggests deterministic payments to settle confirmed balances
- [x] The payer records an external payment and sees it as pending
- [x] The person receiving confirms it; only confirmed payments change balances
- [x] Either person can cancel a pending payment

---

## Late joiners and leaving

### US-15 Catch up after joining
*Milestone 4*

As a **late joiner**, I want a summary of what's been planned and what applies to me, so that I don't need anyone to explain it.

- [x] After joining a trip with activities or expenses, I see a "Catch up" screen
- [x] It shows what’s booked, planned and proposed, and the estimated cost per person

### US-16 Join existing costs
*Milestone 4*

As a **late joiner**, I want to pick which existing costs I'm part of and see my share before confirming, so that the split is fair.

- [x] I can preview eligible equal-split costs and see the hypothetical share for each person
- [x] Explicit confirmation enrolls me through the guarded writer. Shares still add up exactly.
- [x] Costs with a custom split say "Ask [payer] to add you" instead
- [x] Self-enrollment can add only my own share.

### US-22 Review a late joiner's changes
*Milestone 4*

As a **payer or organizer**, I want to be told when someone joins a cost and be able to undo it, so that nobody's split changes without my knowledge.

- [x] The payer sees who joined and how their share changed in Money.
- [x] Show the share change in the trip activity feed.
- [x] The active payer or organizer can preview and confirm removal from an eligible equal split.
- [x] Other profiles cannot remove participants through the enrollment writer.

### US-23 Leave a trip
*Milestone 4*

As a **member**, I want to leave a trip without my payments disappearing, so that the group's balances stay correct.

- [x] Leaving marks me as left; my payments, shares and settlements stay
- [x] I can see my departure summary, related costs and payments, and settle my balance. Current plans, roster and unrelated history are private.
- [x] I'm taken off items I was taking part in
- [x] If I'm the only organizer, I must make someone else organizer first
- [x] The payer of any cost I was in is told, and can review permitted corrections in Money. Former-member shares stay fixed

### US-18 Activity feed
*Milestone 4*

As a **member**, I want to see recent changes, so that I know what changed since I last looked.

- [x] Feed shows who did what and when, newest first, with older pages available
- [x] Covers joins, departures, items, status changes, expenses and payments
