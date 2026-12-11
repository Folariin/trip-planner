"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Icon, ITEM_TYPE_STYLE } from "@/components/ui/Icon";
import { useMutation } from "@/components/useMutation";
import { joinExpenses, type ItemType } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { catchUpTotals, type CatchUpEntry, type CentsRange } from "@/lib/catchUp";
import { formatDay, formatMoney } from "@/lib/format";

export interface CatchUpCost {
  title: string;
  type: ItemType;
  when: string | null;
  payerName: string;
  amountCents: number;
  entry: CatchUpEntry;
}

type JoinableCost = CatchUpCost & { entry: Extract<CatchUpEntry, { kind: "joinable" }> };

export function CatchUpFlow({
  tripId,
  myName,
  currency,
  counts,
  costs,
}: {
  tripId: string;
  myName: string;
  currency: string;
  counts: { booked: number; planned: number; proposed: number };
  costs: CatchUpCost[];
}) {
  const { run, busy } = useMutation();
  const money = (c: number) => formatMoney(c, currency);
  const range = (r: CentsRange) => (r.min === r.max ? money(r.max) : `${money(r.min)}–${money(r.max)}`);

  const existing = costs.filter((c) => c.entry.kind === "existing");
  const joinable = costs.filter((c): c is JoinableCost => c.entry.kind === "joinable");
  const custom = costs.filter((c) => c.entry.kind === "custom");

  // step: -1 = intro, 0..joinable.length-1 = questions, joinable.length = summary
  const [step, setStep] = useState(-1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const totals = useMemo(() => catchUpTotals(costs.map((c) => c.entry), selected), [costs, selected]);
  const current = step >= 0 && step < joinable.length ? joinable[step] : null;
  const summary = step >= joinable.length;

  function answer(inIt: boolean) {
    if (!current) return;
    const next = new Set(selected);
    if (inIt) next.add(current.entry.expenseId);
    else next.delete(current.entry.expenseId);
    setSelected(next);
    setStep(step + 1);
  }

  function confirm() {
    if (totals.toJoin.length === 0) return;
    void run(() => joinExpenses(totals.toJoin), () => onSuccess.joinExpenses(tripId));
  }

  return (
    <>
      <ScreenHeader backHref={`/trips/${tripId}/plan`} backLabel="Skip to the plan" />
      <main className="flex flex-1 flex-col gap-5 px-5 pb-6">
        {joinable.length > 0 && step >= 0 && (
          <div className="flex gap-1.5" aria-label={summary ? "Summary" : `Question ${step + 1} of ${joinable.length}`}>
            {joinable.map((c, i) => (
              <span key={c.entry.expenseId} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-brand" : i === step ? "bg-ink" : "bg-line"}`} />
            ))}
          </div>
        )}

        {step === -1 && (
          <section className="flex flex-1 flex-col gap-5">
            <div>
              <p className="font-semibold text-brand">You’re in, {myName}</p>
              <h1 className="mt-1 font-display text-3xl leading-tight font-bold tracking-tight">Here’s what you missed</h1>
            </div>
            <dl className="grid grid-cols-3 gap-2">
              <Count label="Booked" value={counts.booked} />
              <Count label="Planned" value={counts.planned} />
              <Count label="Ideas" value={counts.proposed} />
            </dl>
            {existing.length > 0 && (
              <p className="rounded-2xl bg-owe-soft p-4 text-sm">
                You’re already in {existing.length} {existing.length === 1 ? "cost" : "costs"}:{" "}
                <span className="font-bold">{money(totals.existingCents)}</span> so far.
              </p>
            )}
            <p className="text-muted">
              {joinable.length > 0
                ? `The group has paid for ${joinable.length} more ${joinable.length === 1 ? "thing" : "things"} you’re not in yet. Say which you’re part of, and your share is worked out for you.`
                : "There’s nothing else for you to join right now."}
            </p>
            <button type="button" onClick={() => setStep(joinable.length > 0 ? 0 : joinable.length)} className="mt-auto h-14 rounded-2xl bg-ink text-base font-semibold text-white">
              {joinable.length > 0 ? "Go through them" : "See my summary"}
            </button>
          </section>
        )}

        {current && (
          <section key={current.entry.expenseId} className="animate-rise flex flex-1 flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <h1 className="font-display text-2xl leading-tight font-bold tracking-tight">Were you part of this?</h1>
              <div className="shrink-0 text-right">
                <p className="text-xs text-muted">Your share so far</p>
                <p className="text-lg font-bold text-owe">{money(totals.totalCents)}</p>
              </div>
            </div>

            <article className="flex flex-1 flex-col gap-4 rounded-3xl border border-line bg-surface p-5">
              <span
                className="flex size-12 items-center justify-center rounded-2xl"
                style={{ backgroundColor: ITEM_TYPE_STYLE[current.type].bg, color: ITEM_TYPE_STYLE[current.type].fg }}
              >
                <Icon name={current.type} size={24} />
              </span>
              <div>
                <h2 className="font-display text-3xl leading-tight font-bold tracking-tight">{current.title}</h2>
                <p className="mt-1 text-muted">{current.when ? formatDay(current.when) : "Not on a specific day"}</p>
              </div>
              <div className="mt-auto grid grid-cols-2 gap-3 border-t border-line pt-4">
                <div>
                  <p className="text-sm text-muted">Total, paid by {current.payerName}</p>
                  <p className="text-xl font-bold">{money(current.amountCents)}</p>
                </div>
                <div>
                  <p className="text-sm text-muted">Your share if you’re in</p>
                  <p className="text-xl font-bold text-brand">{money(current.entry.myShareCents)}</p>
                </div>
              </div>
              <p className="text-sm text-muted">
                Everyone else goes from {range(current.entry.othersBefore)} to {range(current.entry.othersAfter)}.
              </p>
            </article>

            <div className="flex gap-3">
              <button type="button" onClick={() => answer(false)} className="h-14 flex-1 rounded-2xl border-2 border-line bg-surface text-base font-semibold">
                Not me
              </button>
              <button type="button" onClick={() => answer(true)} className="h-14 flex-[1.4] rounded-2xl bg-brand text-base font-semibold text-white">
                I’m in
              </button>
            </div>
          </section>
        )}

        {summary && (
          <section className="animate-rise flex flex-1 flex-col gap-4">
            <h1 className="font-display text-3xl leading-tight font-bold tracking-tight">All caught up</h1>

            {existing.length > 0 && (
              <SummaryGroup title="Already yours" note="Added by the payer. Ask them if this is wrong.">
                {existing.map((c) => (
                  <SummaryRow key={c.entry.expenseId} title={c.title} value={money(c.entry.kind === "existing" ? c.entry.myShareCents : 0)} strong />
                ))}
              </SummaryGroup>
            )}

            {joinable.length > 0 && (
              <SummaryGroup title="You chose">
                {joinable.map((c) => (
                  <SummaryRow
                    key={c.entry.expenseId}
                    title={c.title}
                    value={selected.has(c.entry.expenseId) ? money(c.entry.myShareCents) : "Not me"}
                    strong={selected.has(c.entry.expenseId)}
                  />
                ))}
              </SummaryGroup>
            )}

            {custom.length > 0 && (
              <SummaryGroup title="Needs the payer" note="These have custom splits, so you can’t add yourself. The payer has to adjust them.">
                {custom.map((c) => (
                  <SummaryRow key={c.entry.expenseId} title={c.title} value={`Ask ${c.payerName}`} />
                ))}
              </SummaryGroup>
            )}

            <div className="flex items-baseline justify-between px-1">
              <span className="text-ink-soft">Your share{custom.length ? " (so far)" : ""}</span>
              <span className="font-display text-3xl font-bold">{money(totals.totalCents)}</span>
            </div>

            {joinable.length > 0 && (
              <button type="button" onClick={() => setStep(0)} className="self-start text-sm font-semibold text-muted">
                Change my answers
              </button>
            )}

            <div className="mt-auto flex flex-col gap-2">
              {totals.toJoin.length > 0 ? (
                <>
                  <p className="text-center text-sm text-muted">The people who paid will be told and can undo it.</p>
                  <button type="button" onClick={confirm} disabled={busy} className="h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60">
                    {busy ? "Saving…" : `Join ${totals.toJoin.length} ${totals.toJoin.length === 1 ? "cost" : "costs"}`}
                  </button>
                </>
              ) : null}
              <Link href={`/trips/${tripId}/plan`} className="flex h-12 items-center justify-center font-semibold text-brand">
                See the plan
              </Link>
            </div>
          </section>
        )}
      </main>
    </>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse rounded-2xl border border-line bg-surface p-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-2xl font-bold">{value}</dd>
    </div>
  );
}

function SummaryGroup({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="text-xs font-semibold tracking-wider text-muted uppercase">{title}</h2>
      <ul className="divide-y divide-line-soft rounded-2xl border border-line bg-surface px-4">{children}</ul>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

function SummaryRow({ title, value, strong }: { title: string; value: string; strong?: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <span className="font-semibold">{title}</span>
      <span className={strong ? "font-bold" : "text-muted"}>{value}</span>
    </li>
  );
}
