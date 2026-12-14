"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePendingExpense } from "@/lib/api/use-pending-expense";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Avatar } from "@/components/ui/Avatar";
import { useMutation } from "@/components/useMutation";
import { createExpense } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { splitEvenly } from "@/lib/balances";
import {
  defaultExpenseMembers, expenseTitle, MAX_EXPENSE_CENTS, MAX_EXPENSE_TITLE,
  expenseRoster, validExpense, validExpenseTitle, type ExpenseRequest,
} from "@/lib/api/expense-request";
import { formatMoney } from "@/lib/format";

interface Person {
  id: string;
  name: string;
}

export function AddCostForm({
  tripId,
  currency,
  meId,
  members,
  item,
  canWrite,
  missingItem,
}: {
  tripId: string;
  currency: string;
  meId: string;
  members: Person[];
  item: { id: string; title: string; participantIds: string[]; everyoneParticipates?: boolean; estimatedCents: number | null } | null;
  canWrite: boolean;
  missingItem: boolean;
}) {
  const { run, busy: saving } = useMutation();
  const [title, setTitle] = useState(item?.title ?? "");
  const [digits, setDigits] = useState("");
  const [payer, setPayer] = useState(meId);
  const [inSplit, setInSplit] = useState(() => defaultExpenseMembers(item, members.map((m) => m.id)));
  const router = useRouter();
  const { pending, storeRequest } = usePendingExpense(tripId, meId);
  const [error, setError] = useState("");
  const cents = Number(digits || "0");
  const roster = expenseRoster(payer, inSplit, members.map((member) => member.id));
  const ordered = roster.needsReview ? [] : roster.eligibleSelection;
  const shares = cents > 0 && ordered.length ? splitEvenly(cents, ordered) : [];
  const each = shares.length ? shares[shares.length - 1].shareCents : 0;
  const uneven = shares.length > 1 && shares[0].shareCents !== each;
  const canSave = canWrite && !missingItem && !roster.needsReview && members.some((m) => m.id === payer)
    && validExpense({ title, amountCents: cents, paidBy: payer, memberIds: ordered });
  const name = (id: string) => (id === meId ? "You" : members.find((m) => m.id === id)?.name ?? "?");

  function press(key: string) {
    if (key === "del") return setDigits(digits.slice(0, -1));
    const next = (digits + key).replace(/^0+/, "");
    if (Number(next) <= MAX_EXPENSE_CENTS) setDigits(next);
  }

  function toggle(id: string) {
    setInSplit(inSplit.includes(id) ? inSplit.filter((x) => x !== id) : [...inSplit, id]);
  }

  async function save(retry?: ExpenseRequest) {
    if (!canWrite || (!retry && (!canSave || pending))) return;
    setError("");
    await run(async () => {
      const request = retry ?? {
        tripId, actorId: meId, requestId: crypto.randomUUID(), title: expenseTitle(title),
        amountCents: cents, paidBy: payer, memberIds: ordered, itemId: item?.id ?? null,
      };
      try { storeRequest(request); }
      catch {
        const message = "This browser could not store the request for safe recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      const result = await createExpense(request);
      if (result.ok || !retry) storeRequest(null);
      if (!result.ok) {
        setError(result.error.message);
        if (result.error.code === "invalid" || result.error.code === "forbidden") router.refresh();
      }
      return result;
    }, () => onSuccess.createExpense(tripId));
  }

  const moneyHref = `/trips/${tripId}/money`;
  return (
    <>
      <ScreenHeader backHref={moneyHref} backLabel="Back to Money" title="Record a cost" />
      <main className="flex flex-1 flex-col gap-4 px-5 pb-5">
        {error && <p role="alert" className="text-sm text-owe">{error}</p>}
        {pending ? (
          <section className="grid gap-3 rounded-2xl border border-line p-4">
            <h2 className="font-semibold">Confirm “{pending.title}” · {formatMoney(pending.amountCents, currency)}</h2>
            <p role="status" className="text-sm text-muted">
              {saving ? "Checking this cost…" : "This cost may already have been recorded. Check Money or retry the same request."}
            </p>
            {canWrite && <button type="button" disabled={saving} onClick={() => void save(pending)}
              className="min-h-11 rounded-xl bg-ink px-3 font-semibold text-white">Retry this cost</button>}
            <Link href={moneyHref} className="min-h-10 font-semibold text-brand">Check Money</Link>
            <button type="button" disabled={saving} className="min-h-10 text-sm font-semibold"
              onClick={() => {
                if (window.confirm("Stop retrying this request? If the cost was saved, it will stay in Money.")) storeRequest(null);
              }}>Dismiss recovery</button>
          </section>
        ) : !canWrite || missingItem ? (
          <p role="status" className="text-sm text-muted">{missingItem ? "This itinerary item is no longer available." : "Recording costs is available to active trip members in live trips."}</p>
        ) : (
        <fieldset disabled={saving} className="flex flex-1 flex-col gap-4">
        <label htmlFor="cost-title" className="sr-only">What was it for?</label>
        <input
          id="cost-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What was it for?"
          aria-describedby="cost-title-help"
          className="h-12 rounded-2xl border-2 border-line bg-surface px-4 text-center text-base font-semibold outline-none focus:border-brand"
        />

        <p id="cost-title-help" className="text-sm text-muted">
          {[...expenseTitle(title)].length > MAX_EXPENSE_TITLE ? "Use 120 characters or fewer."
            : title && !validExpenseTitle(title) ? "Enter a title with visible characters." : "Enter a title and a positive amount."}
        </p>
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

        {roster.needsReview && (
          <section aria-label="Review the expense split" className="grid gap-2 rounded-2xl border-2 border-owe p-4">
            <p role="alert" className="font-semibold">Trip membership changed. Review the split before saving.</p>
            {roster.unavailablePayer && <p>Choose a new payer. The previous payer is no longer active.</p>}
            {roster.unavailableMembers.length > 0 && <p>
              {roster.unavailableMembers.length === 1 ? "One selected person is" : `${roster.unavailableMembers.length} selected people are`} no longer active.
            </p>}
            <button type="button" className="min-h-10 text-left font-semibold text-brand"
              onClick={() => {
                setInSplit(roster.eligibleSelection);
                if (roster.unavailablePayer) setPayer("");
              }}>Review updated split</button>
          </section>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Paid by</legend>
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5">
            {members.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={payer === m.id}
                onClick={() => setPayer(m.id)}
                disabled={roster.needsReview}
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
          <legend className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Split between · tap to include or exclude</legend>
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
                  disabled={roster.needsReview}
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
          onClick={() => void save()}
          disabled={!canSave || saving}
          className="h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-40"
        >
          {saving ? "Saving…" : payer ? `Save · ${name(payer)} paid` : "Choose a payer"}
        </button>
        </fieldset>
        )}
      </main>
    </>
  );
}
