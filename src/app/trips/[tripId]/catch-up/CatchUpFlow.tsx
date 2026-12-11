"use client";

import Link from "next/link";
import { useState } from "react";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Icon, ITEM_TYPE_STYLE } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { joinExpenses, type ItemType, type SplitType } from "@/lib/api";
import { formatDay, formatMoney } from "@/lib/format";

export interface CatchUpCost {
  id: string;
  title: string;
  type: ItemType;
  when: string | null;
  payerName: string;
  amountCents: number;
  splitType: SplitType;
  alreadyIn: boolean;
  shareNowCents: number;
  shareWithMeCents: number;
}

type Answer = "in" | "out";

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
  const { showResult } = useToast();
  const [step, setStep] = useState(-1); // -1 = intro, costs.length = summary
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [saving, setSaving] = useState(false);
  const money = (c: number) => formatMoney(c, currency);

  const myTotal = costs.reduce((sum, c) => sum + (answers[c.id] === "in" ? c.shareWithMeCents : 0), 0);
  const current = step >= 0 && step < costs.length ? costs[step] : null;

  function answer(a: Answer) {
    if (!current) return;
    setAnswers({ ...answers, [current.id]: a });
    setStep(step + 1);
  }

  async function confirm() {
    const ids = costs.filter((c) => answers[c.id] === "in" && !c.alreadyIn && c.splitType === "equal").map((c) => c.id);
    setSaving(true);
    showResult(await joinExpenses(ids), "You’re in. Everyone’s shares are updated.");
    setSaving(false);
  }

  return (
    <>
      <ScreenHeader backHref={`/trips/${tripId}/plan`} backLabel="Skip to the plan" />
      <main className="flex flex-1 flex-col gap-5 px-5 pb-6">
        {/* Progress */}
        {costs.length > 0 && (
          <div className="flex gap-1.5" aria-label={`Step ${Math.max(0, step) + 1} of ${costs.length + 1}`}>
            {costs.map((c, i) => (
              <span key={c.id} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-brand" : i === step ? "bg-ink" : "bg-line"}`} />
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
            <p className="text-muted">
              The group has already paid for {costs.length} {costs.length === 1 ? "thing" : "things"}. Go through them and
              say which you’re part of. Your share is worked out for you, and everyone else’s goes down.
            </p>
            <button type="button" onClick={() => setStep(0)} className="mt-auto h-14 rounded-2xl bg-ink text-base font-semibold text-white">
              {costs.length ? "Go through the costs" : "See the plan"}
            </button>
          </section>
        )}

        {current && (
          <section key={current.id} className="animate-rise flex flex-1 flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <h1 className="font-display text-2xl leading-tight font-bold tracking-tight">Were you part of this?</h1>
              <div className="shrink-0 text-right">
                <p className="text-xs text-muted">Your share so far</p>
                <p className="text-lg font-bold text-owe">{money(myTotal)}</p>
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
                  <p className="text-xl font-bold text-brand">{money(current.shareWithMeCents)}</p>
                </div>
              </div>
              <p className="text-sm text-muted">
                {current.alreadyIn
                  ? `${current.payerName} already added you to this one.`
                  : current.splitType === "custom"
                    ? `This has a custom split, so ${current.payerName} needs to add you.`
                    : `Everyone else goes from ${money(current.shareNowCents)} to ${money(current.shareWithMeCents)}.`}
              </p>
            </article>

            <div className="flex gap-3">
              <button type="button" onClick={() => answer("out")} className="h-14 flex-1 rounded-2xl border-2 border-line bg-surface text-base font-semibold">
                Not me
              </button>
              <button type="button" onClick={() => answer("in")} className="h-14 flex-[1.4] rounded-2xl bg-brand text-base font-semibold text-white">
                I’m in
              </button>
            </div>
          </section>
        )}

        {step >= costs.length && costs.length > 0 && (
          <section className="animate-rise flex flex-1 flex-col gap-4">
            <h1 className="font-display text-3xl leading-tight font-bold tracking-tight">All caught up</h1>
            <ul className="divide-y divide-line-soft rounded-2xl border border-line bg-surface px-4">
              {costs.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                  <span className="font-semibold">{c.title}</span>
                  <span className={answers[c.id] === "in" ? "font-bold" : "text-muted"}>
                    {answers[c.id] === "in" ? money(c.shareWithMeCents) : "Not me"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between px-1">
              <span className="text-ink-soft">Your share</span>
              <span className="font-display text-3xl font-bold">{money(myTotal)}</span>
            </div>
            <p className="text-sm text-muted">The people who paid will be told and can undo it if something’s wrong.</p>
            <button type="button" onClick={() => setStep(0)} className="self-start text-sm font-semibold text-muted">
              Change my answers
            </button>
            <div className="mt-auto flex flex-col gap-2">
              <button type="button" onClick={confirm} disabled={saving} className="h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60">
                Confirm my share
              </button>
              <Link href={`/trips/${tripId}/plan`} className="flex h-12 items-center justify-center font-semibold text-brand">
                See the plan
              </Link>
            </div>
          </section>
        )}

        {step >= 0 && costs.length === 0 && (
          <Link href={`/trips/${tripId}/plan`} className="flex h-14 items-center justify-center rounded-2xl bg-ink font-semibold text-white">
            See the plan
          </Link>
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
