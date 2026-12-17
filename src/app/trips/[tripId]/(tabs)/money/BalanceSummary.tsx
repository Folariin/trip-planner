import { SettleActions } from "./SettleActions";
import { Avatar } from "@/components/ui/Avatar";
import type { Member, TripSettlement, TripExpense } from "@/lib/api/types";
import { summarizeBalances } from "@/lib/balances";
import { formatMoney } from "@/lib/format";

export function BalanceSummary({ tripId, members, expenses, settlements, viewerId, currency, settlementsEnabled }: {
  tripId: string;
  members: Member[];
  expenses: TripExpense[];
  settlements: TripSettlement[];
  viewerId: string;
  settlementsEnabled: boolean;
  currency: string;
}) {
  const roster = new Map(members.map((member) => [member.id, member]));
  const name = (id: string) => roster.get(id)?.displayName ?? "Former member";
  const money = (amount: number) => formatMoney(amount, currency);
  const { balances, payments } = summarizeBalances([...roster.keys()], expenses, settlements);
  const mine = balances.find((balance) => balance.memberId === viewerId)?.netCents ?? 0;
  const card = "flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5";
  const heading = "text-xs font-semibold tracking-wider text-muted uppercase";

  return (
    <>
      <section aria-label="Your balance" className={`rounded-3xl p-5 ${mine < 0 ? "bg-owe-soft text-ink" : "bg-brand text-white"}`}>
        <p className="text-sm font-semibold">{mine < 0 ? "You owe" : mine > 0 ? "You’re owed" : "You’re settled"}</p>
        <p className="font-display text-5xl font-bold tracking-tight">{money(Math.abs(mine))}</p>
      </section>

      <section aria-labelledby="balances-heading" className={card}>
        <h2 id="balances-heading" className={heading}>Where everyone stands</h2>
        <ul className="divide-y divide-line-soft">
          {balances.map((balance) => (
            <li key={balance.memberId} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar id={balance.memberId} name={name(balance.memberId)} size="sm" dimmed={roster.get(balance.memberId)?.status === "left"} />
                  <span className="min-w-0 wrap-anywhere font-semibold">
                    {name(balance.memberId)}{balance.memberId === viewerId && " (you)"}
                    {roster.get(balance.memberId)?.status === "left" && <span className="ml-2 text-xs font-normal text-muted">Left trip</span>}
                  </span>
                </div>
                <span className={`text-sm font-bold ${balance.netCents < 0 ? "text-owe" : balance.netCents > 0 ? "text-brand" : "text-muted"}`}>
                  {balance.netCents === 0 ? "Settled" : `${balance.netCents < 0 ? "Owes" : "Is owed"} ${money(Math.abs(balance.netCents))}`}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-muted">Paid for expenses</dt><dd className="font-semibold">{money(balance.paidCents)}</dd></div>
                <div><dt className="text-muted">Expense share</dt><dd className="font-semibold">{money(balance.shareCents)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      </section>

      <SettleActions key={viewerId} tripId={tripId} actorId={viewerId} enabled={settlementsEnabled}
        names={Object.fromEntries(members.map((member) => [member.id, member.displayName]))}
        credits={Object.fromEntries(balances.map((balance) => [balance.memberId, Math.max(0, balance.netCents)]))}
        currency={currency} payments={payments} history={settlements}
        settled={balances.every((balance) => balance.netCents === 0)}
        emptyLedger={expenses.length === 0 && settlements.length === 0} />
    </>
  );
}
