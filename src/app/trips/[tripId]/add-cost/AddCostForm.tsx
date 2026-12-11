"use client";

import { useState } from "react";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Avatar } from "@/components/ui/Avatar";
import { useMutation } from "@/components/useMutation";
import { createExpense } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { splitEvenly } from "@/lib/balances";
import { formatMoney } from "@/lib/format";

interface Person {
  id: string;
  name: string;
}

const MAX_DIGITS = 8; // up to $999,999.99

export function AddCostForm({
  tripId,
  currency,
  meId,
  members,
  item,
}: {
  tripId: string;
  currency: string;
  meId: string;
  members: Person[];
  item: { id: string; title: string; participantIds: string[]; estimatedCents: number | null } | null;
}) {
  const { run, busy: saving } = useMutation();
  const [title, setTitle] = useState(item?.title ?? "");
  const [digits, setDigits] = useState("");
  const [payer, setPayer] = useState(meId);
  const defaultSplit = item && item.participantIds.length ? item.participantIds : members.map((m) => m.id);
  const [inSplit, setInSplit] = useState<string[]>(defaultSplit);

  const cents = Number(digits || "0");
  const ordered = members.map((m) => m.id).filter((id) => inSplit.includes(id));
  const shares = cents > 0 && ordered.length ? splitEvenly(cents, ordered) : [];
  const each = shares.length ? shares[shares.length - 1].shareCents : 0;
  const uneven = shares.length > 1 && shares[0].shareCents !== each;
  const canSave = cents > 0 && ordered.length > 0 && title.trim().length > 0;
  const name = (id: string) => (id === meId ? "You" : members.find((m) => m.id === id)?.name ?? "?");

  function press(key: string) {
    if (key === "del") return setDigits(digits.slice(0, -1));
    const next = (digits + key).replace(/^0+/, "");
    if (next.length <= MAX_DIGITS) setDigits(next);
  }

  function toggle(id: string) {
    setInSplit(inSplit.includes(id) ? inSplit.filter((x) => x !== id) : [...inSplit, id]);
  }

  async function save() {
    if (!canSave) return;
    await run(
      () =>
        createExpense(tripId, {
          title: title.trim(),
          amountCents: cents,
          paidBy: payer,
          shares,
          splitType: "equal",
          itemId: item?.id ?? null,
        }),
      () => onSuccess.createExpense(tripId),
    );
  }

  return (
    <>
      <ScreenHeader backHref={`/trips/${tripId}/plan`} backLabel="Cancel" title="Record a cost" />
      <main className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <label htmlFor="cost-title" className="sr-only">What was it for?</label>
        <input
          id="cost-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What was it for?"
          className="h-12 rounded-2xl border-2 border-line bg-surface px-4 text-center text-base font-semibold outline-none focus:border-brand"
        />

        <div className="flex flex-col items-center gap-1">
          <output aria-live="polite" className="font-display text-6xl leading-none font-bold tracking-tighter">
            {formatMoney(cents, currency)}
          </output>
          {item?.estimatedCents ? (
            <span className="text-sm text-muted">Estimated {formatMoney(item.estimatedCents, currency)}</span>
          ) : null}
          <span className="mt-1 rounded-full bg-brand-soft px-3 py-1 text-sm font-semibold text-brand-ink">
            {ordered.length === 0
              ? "Choose who it’s for"
              : cents === 0
                ? `Split between ${ordered.length}`
                : `${uneven ? "About " : ""}${formatMoney(each, currency)} each · ${ordered.length} people`}
          </span>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Paid by</legend>
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5">
            {members.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={payer === m.id}
                onClick={() => setPayer(m.id)}
                className={`h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${
                  payer === m.id ? "bg-ink text-white" : "border border-line bg-surface"
                }`}
              >
                {name(m.id)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Split between · tap to leave out</legend>
          <div className="grid grid-cols-5 gap-2">
            {members.map((m) => {
              const on = inSplit.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${name(m.id)}${on ? ", in the split" : ", left out"}`}
                  onClick={() => toggle(m.id)}
                  className="flex flex-col items-center gap-1"
                >
                  <span className={`rounded-full p-0.5 ${on ? "ring-2 ring-brand" : ""}`}>
                    <Avatar id={m.id} name={m.name} size="lg" dimmed={!on} />
                  </span>
                  <span className={`text-xs font-semibold ${on ? "" : "text-muted line-through"}`}>{name(m.id)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-auto grid grid-cols-3 gap-2" role="group" aria-label="Amount keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "del"].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => press(k)}
              aria-label={k === "del" ? "Delete last digit" : k}
              className="h-13 rounded-2xl border border-line bg-surface text-2xl font-semibold active:bg-line"
            >
              {k === "del" ? "⌫" : k}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={save}
          disabled={!canSave || saving}
          className="h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-40"
        >
          {saving ? "Saving…" : `Save · ${name(payer)} paid`}
        </button>
      </main>
    </>
  );
}
