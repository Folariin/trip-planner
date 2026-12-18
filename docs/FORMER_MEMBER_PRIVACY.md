# Former-member privacy

PR U implements the approved boundary for [#136](https://github.com/Folariin/trip-planner/issues/136). Trip membership and settlement authority are distinct from access to current trip details.

| Surface | Active member | Former member | Outsider or visitor | Rejoined member |
| --- | --- | --- | --- | --- |
| Trip and People | Current trip details and roster | Own membership and the label captured at departure. No current dates, destination, roster or profile enumeration from this trip. | No private trip reads. A valid invitation is still a bearer credential with a narrow preview. | Restores current reads as an ordinary active member. |
| Plan and Catch up | Normal authorized reads and writes | No itinerary, attendance, plans or itinerary snapshot. Old routes open the departure summary. | No private plans. | Restores active access. Everyone follows the current roster. Explicit attendance is not automatically restored. |
| Costs | Full authorized ledger | Expenses they paid or share, with their own cents and payer label. An expense payer sees their own paid total; recipients see their own share. No raw expense or share rows. | None. | Active ledger access resumes. |
| Later cost changes | Active expense policy | Recent corrections and deletions directly affecting their recorded costs, with minimal previous attribution and amounts. | None. | Active ledger and Activity access resume. |
| Settlements | Trip history; party-only confirmation and cancellation | Party-only pending, confirmed and cancelled records, with minimum counterparty names. Can still record eligible repayments, confirm receipts and cancel pending payments. | None. | Standard active permissions. |
| Activity and Realtime | Trip-wide Activity and activity inserts | No general Activity. Viewer-addressed access or finance signals contain a category and identifiers only. Financial details are fetched through scoped reads. | No private Activity or viewer signals. | Trip-wide authorized activity resumes. |
| Invitations | Active members can read the current credential; active organizers can rotate it. | Valid bearer link can preview or rejoin; no special access to invitation credentials or reset history. | Valid bearer preview and normal join flow only. | Ordinary active access; organizer role is never restored automatically. |

## Departure and compatibility

The membership transition and departure record commit in one transaction under the existing trip row lock. The membership revision identifies the departure generation; stored labels do not follow later metadata changes. The transition immediately changes raw read authorization. There is no wall-clock filter on mutable itinerary or Activity rows. Legacy left rows get a neutral “Former trip” label and retain the recorded departure time where available. The migration does not guess their earlier titles, routes, or lost history. Active reads through other shared trips remain independently authorized.

Cost history links only the viewer’s own payer or share relationship. A relevant expense can have updated attribution; later correction/deletion notices keep the previous payer label and the viewer’s affected amounts separately. The UI shows recent notices and paginates current cost rows. Records deleted before this migration cannot be reconstructed from generic old Activity summaries. A participant’s future balance is calculated by the same integer-cent settlement ledger the payment writer uses, including confirmed payments only. Scoped payment history remains directly readable under party RLS.

Former debtors receive a single eligible payment option with the amount capped by both sides’ pending reservations and existing payment bounds. That prospective counterparty is shown only where a repayment can currently be recorded. The database recomputes the option under the trip lock, and the existing settlement writer still validates the amount and parties. Exact receipts are honored before applying the new recipient-selection rule. There are no counterpart balance or roster endpoints for former members.

## Live access boundary

Raw Activity INSERT delivery continues for active members under its SELECT policy. The publication also includes INSERTs to a viewer-scoped signal table. It never includes updates or deletes. Existing subscriptions are reauthorized through RLS, so a socket established while active cannot receive later trip-wide events after departure. Access signals hard-reload the active document when membership has changed, clearing Next.js’s in-memory route cache. Before periodic reconciliation and on reconnect/focus, the client checks its own current membership. Restored back/forward cache documents reload. Server reads enforce authorization independently of the browser. Data previously received while authorized cannot be recalled from screenshots, memory dumps or an already-offline browser.

Cross-trip profile sharing now requires that the requesting member be active in a shared trip; financial names for former viewers are projected only through their records. The invite preview still uses the existing intended bearer projection. Receipt recovery confirms existing mutations without restoring access. No raw external payment is processed.

Follow-up decisions include retention of viewer signals and cost notices, whether older notices need pagination, and any future archival itinerary product. Existing receipt retention work stays in #117.
