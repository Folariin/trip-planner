import Link from "next/link";
import { EnrollmentPanel, type ExpensePreview } from "./EnrollmentPanel";
import { canRemoveShare, previewEnrollment } from "@/lib/expenseEnrollment";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Icon, ITEM_TYPE_STYLE } from "@/components/ui/Icon";
import type { Item, Member, TripExpense } from "@/lib/api/types";
import type { Balance } from "@/lib/balances";
import { activityGroups, planCatchUp } from "@/lib/catchUp";
import { formatDay, formatMoney } from "@/lib/format";

const sections = { booked: "Booked", planned: "Planned", proposed: "Proposed" } as const;

export function CatchUpFlow({ tripId, tripName, currency, viewer, members, items, expenses, balance, enabled, removeId, removeUser, removeRevision }: {
  tripId: string;
  tripName: string;
  currency: string;
  viewer: Member;
  members: Member[];
  items: Item[];
  expenses: TripExpense[];
  balance: Balance;
  enabled: boolean;
  removeId?: string;
  removeUser?: string;
  removeRevision?: string;
}) {
  const money = (cents: number) => formatMoney(cents, currency);
  const names = new Map(members.map((member) => [member.id, member.displayName]));
  const name = (id: string) => names.get(id) ?? "the payer";
  const active = new Set(members.filter((member) => member.status === "active").map((member) => member.id));
  const groups = activityGroups(items, active, viewer.id);
  const entries = planCatchUp(expenses, viewer.id, active);
  const removalRequested = !!removeId || !!removeUser;
  const previews: ExpensePreview[] = [];
  for (const [index, expense] of expenses.entries()) {
    if (!removalRequested && entries[index].kind === "joinable") {
      const entry = entries[index];
      if (entry.kind === "joinable") previews.push({ expense, after: entry.sharesIfJoined });
    }
    if (removalRequested && removeId === expense.id && removeUser && enabled
      && String(expense.revision) === removeRevision && canRemoveShare(expense, viewer, active, removeUser)) {
      const after = previewEnrollment(expense, removeUser, true);
      if (after) previews.push({ expense, after, removeUser });
    }
  }
  const plan = `/trips/${tripId}/plan`;
  const card = "grid gap-2 rounded-2xl border border-line bg-surface p-4";

  return (
    <>
      <ScreenHeader backHref={plan} backLabel="Skip to Plan" title="Catch up" />
      <main className="flex flex-1 flex-col gap-5 px-5 pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight">Catch up on {tripName}</h1>
        {viewer.status === "left" && <p className="text-sm text-muted">You’ve left this trip. You can still review your recorded costs and balance.</p>}
        {items.length === 0 && expenses.length === 0 && <p className="rounded-2xl bg-brand-soft p-4">There are no activities or recorded expenses yet.</p>}
        <section aria-labelledby="commitments" className={card}>
          <h2 id="commitments" className="font-semibold">Your recorded commitments</h2>
          <p className="text-sm">Your recorded expense shares: <strong>{money(balance.shareCents)}</strong></p>
          <p className="text-sm">You paid: <strong>{money(balance.paidCents)}</strong></p>
          <p className="text-sm">{balance.netCents === 0 ? "Your balance is settled." :
            `${balance.netCents < 0 ? "You owe" : "You’re owed"} ${money(Math.abs(balance.netCents))} after confirmed payments.`}</p>
        </section>

        <section aria-labelledby="activity-summary" className="grid gap-3">
          <h2 id="activity-summary" className="text-lg font-bold">Itinerary and estimates</h2>
          <p className="text-sm text-muted">Estimates are based on current participants. Recorded expenses are listed separately below.</p>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(sections).map(([status, label]) => {
              const group = groups[status as keyof typeof sections];
              return <a key={status} href={`#catch-up-${status}`} className={card}>
                <span className="font-display text-2xl font-bold">{group.length}</span>
                <span className="text-sm text-muted">{label}</span>
              </a>;
            })}
          </div>
          {(["booked", "planned", "proposed"] as const).map((status) => (
            <section key={status} id={`catch-up-${status}`} aria-labelledby={`catch-up-title-${status}`} className="grid gap-2">
              <h3 id={`catch-up-title-${status}`} className="font-semibold">{sections[status]}</h3>
              {groups[status].length === 0 ? <p className="text-sm text-muted">No {status} activities.</p> : (
                <ul className="grid gap-2">
                  {groups[status].map(({ item, shares, mine }) => {
                    const amounts = shares.map((share) => share.shareCents);
                    const min = Math.min(...amounts), max = Math.max(...amounts);
                    return (
                      <li key={item.id} className={card}>
                        <div className="flex items-center gap-2">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl"
                            style={{ backgroundColor: ITEM_TYPE_STYLE[item.type].bg, color: ITEM_TYPE_STYLE[item.type].fg }}>
                            <Icon name={item.type} size={16} />
                          </span>
                          <span className="font-semibold wrap-anywhere">{item.title}</span>
                        </div>
                        {item.day && <p className="text-sm text-muted">{formatDay(item.day)}</p>}
                        <p className="text-sm text-muted">{item.estimatedCents === null ? "No estimate yet" :
                          `Group estimate: ${money(item.estimatedCents)}`}</p>
                        {amounts.length > 0 && <p className="text-sm text-muted">
                          Estimated per person: {min === max ? money(min) : `${money(min)}–${money(max)}`}
                          {mine !== undefined && ` · Your estimate: ${money(mine)}`}
                        </p>}
                        {item.estimatedCents !== null && !amounts.length && <p className="text-sm text-muted">No participants to split this estimate.</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
        </section>

        <section aria-labelledby="recorded-expenses" className="grid gap-3">
          <h2 id="recorded-expenses" className="text-lg font-bold">Recorded expenses</h2>
          {!expenses.length && <p className="text-sm text-muted">No expenses have been recorded.</p>}
          {expenses.map((expense, index) => {
            const entry = entries[index];
            return (
              <article className={card} key={expense.id}>
                <h3 className="font-semibold wrap-anywhere">{expense.title}</h3>
                <p className="text-sm text-muted">Recorded total: {money(expense.amountCents)} · paid by {name(expense.paidBy)}</p>
                {entry.kind === "existing" && <p className="text-sm font-semibold">Your recorded share: {money(entry.myShareCents)}</p>}
                {entry.kind === "custom" && viewer.status === "active" && <p className="text-sm">Ask {name(expense.paidBy)} to add you.</p>}
                {entry.kind === "unavailable" && <p className="text-sm text-muted">{entry.reason === "former-viewer"
                  ? "You have no recorded share in this expense." : entry.reason === "former-participant" ? "This split includes former members whose shares must stay fixed." : "This split needs the payer to review it."}</p>}
                {entry.kind === "custom" && viewer.status === "left" && <p className="text-sm text-muted">You have no recorded share in this expense.</p>}
              </article>
            );
          })}
        </section>
        <EnrollmentPanel key={`${tripId}:${viewer.id}:${removeId ?? ""}:${removeUser ?? ""}`}
          tripId={tripId} actorId={viewer.id} currency={currency} enabled={enabled}
          names={Object.fromEntries(names)} previews={previews} removalRequested={removalRequested} />
        {removalRequested && <Link href={`/trips/${tripId}/money`} className="font-semibold text-brand">Back to Money</Link>}
        <div className="grid gap-2">
          <Link href={plan} className="flex min-h-12 items-center justify-center rounded-2xl bg-ink font-semibold text-white">Continue to Plan</Link>
          <Link href={`${plan}?mine=1`} className="flex min-h-12 items-center justify-center font-semibold text-brand">See what applies to me</Link>
        </div>
      </main>
    </>
  );
}
