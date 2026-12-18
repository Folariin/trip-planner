"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePendingExpense } from "@/lib/api/use-pending-expense";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Avatar } from "@/components/ui/Avatar";
import { useMutation } from "@/components/useMutation";
import { writeExpense } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { splitEvenly } from "@/lib/balances";
import {
  defaultExpenseMembers, expenseTitle, MAX_EXPENSE_CENTS, MAX_EXPENSE_TITLE,
  customExpenseShares, expenseRoster, validExpense, validExpenseTitle, type ExpenseRequest,
} from "@/lib/api/expense-request";
import type { TripExpense } from "@/lib/api/types";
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
  canRetry,
  isOrganizer,
  missingItem,
  expense,
  editing,
  formerMembers,
}: {
  tripId: string;
  currency: string;
  meId: string;
  members: Person[];
  item: { id: string; title: string; participantIds: string[]; everyoneParticipates?: boolean; estimatedCents: number | null } | null;
  canWrite: boolean;
  canRetry: boolean;
  isOrganizer: boolean;
  missingItem: boolean;
  expense?: TripExpense;
  editing: boolean;
  formerMembers: Person[];
}) {
  const { run, busy: saving } = useMutation();
  const [baseExpense, setBaseExpense] = useState(expense);
  const [title, setTitle] = useState(expense?.title ?? item?.title ?? "");
  const [entryCurrency, setEntryCurrency] = useState(currency);
  const currencyChanged = entryCurrency !== currency;
  const [digits, setDigits] = useState(expense ? String(expense.amountCents) : "");
  const [payer, setPayer] = useState(expense?.paidBy ?? meId);
  const [inSplit, setInSplit] = useState(() => expense?.shares.map((share) => share.memberId)
    ?? defaultExpenseMembers(item, members.map((member) => member.id)));
  const activeIds = members.map((member) => member.id);
  const locked = baseExpense?.shares.filter((share) => !activeIds.includes(share.memberId)) ?? [];
  const [custom, setCustom] = useState(() => expense?.splitType === "custom");
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(
    (expense?.shares ?? []).map((share) => [share.memberId, (share.shareCents / 100).toFixed(2)]),
  ));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [conflict, setConflict] = useState(false);
  const router = useRouter();
  const { pending, storeRequest } = usePendingExpense(tripId, meId);
  const [error, setError] = useState("");
  const cents = Number(digits || "0");
  const involvesFormerMembers = locked.length > 0 || (!!baseExpense && !activeIds.includes(baseExpense.paidBy));
  const canDelete = canWrite && (isOrganizer || !involvesFormerMembers);
  const canReassignPayer = !baseExpense || isOrganizer || baseExpense.paidBy === meId;
  const canRemove = canReassignPayer;
  const payerOptions = baseExpense && !activeIds.includes(baseExpense.paidBy)
    ? [...members, { id: baseExpense.paidBy, name: formerMembers.find((person) => person.id === baseExpense.paidBy)?.name ?? "Former payer" }]
    : members;
  const roster = expenseRoster(
    payerOptions.some((person) => person.id === payer) ? "" : payer,
    inSplit, [...activeIds, ...locked.map((share) => share.memberId)],
  );
  const ordered = roster.eligibleSelection;
  const allocations = customExpenseShares(ordered, amounts);
  const keepEqual = !custom && baseExpense?.splitType === "equal" && cents === baseExpense.amountCents
    && ordered.length === baseExpense.shares.length && baseExpense.shares.every((share) => ordered.includes(share.memberId));
  const lockedChanged = locked.length > 0 && !keepEqual && (!custom || locked.some((share) =>
    !allocations.shares.some((part) => part.user_id === share.memberId && part.share_cents === share.shareCents)));
  const needsReview = roster.needsReview || lockedChanged;
  const shares = keepEqual ? baseExpense!.shares : cents > 0 && ordered.length && !needsReview ? splitEvenly(cents, ordered) : [];
  const protectedChange = !canRemove && !!baseExpense && baseExpense.shares.some((share) => !ordered.includes(share.memberId)
    || share.shareCents > 0 && (custom
      ? allocations.shares.some((part) => part.user_id === share.memberId && part.share_cents === 0)
      : shares.some((part) => part.memberId === share.memberId && part.shareCents === 0)));
  const shareCents = shares.map((share) => share.shareCents);
  const lowestShare = shareCents.reduce((lowest, share) => Math.min(lowest, share), cents);
  const highestShare = shareCents.reduce((highest, share) => Math.max(highest, share), 0);
  const newerVersion = !!baseExpense && !!expense && baseExpense.revision !== expense.revision;
  const stale = !!baseExpense && (!expense || newerVersion || conflict);
  const canSave = canWrite && !currencyChanged && !protectedChange && !missingItem && !needsReview && !stale && !!payer
    && (canReassignPayer || payer === baseExpense?.paidBy)
    && validExpense({ title, amountCents: cents, paidBy: payer, memberIds: ordered })
    && (!custom || (allocations.valid && allocations.allocated === cents));
  const name = (id: string) => (id === meId ? "You" :
    [...members, ...formerMembers].find((person) => person.id === id)?.name ?? "Former member");

  function press(key: string) {
    if (key === "del") return setDigits(digits.slice(0, -1));
    const next = (digits + key).replace(/^0+/, "");
    if (Number(next) <= MAX_EXPENSE_CENTS) setDigits(next);
  }

  function toggle(id: string) {
    if (!canRemove && baseExpense?.shares.some((share) => share.memberId === id)) return;
    setInSplit(inSplit.includes(id) ? inSplit.filter((x) => x !== id) : [...inSplit, id]);
  }

  async function save(retry?: ExpenseRequest, deleting = false) {
    if (retry ? !canRetry : !canWrite || pending || (deleting
      ? !confirmingDelete || !canDelete || !baseExpense?.revision || stale
      : !canSave)) return;
    setError("");
    await run(async () => {
      const request: ExpenseRequest = retry ?? {
        tripId, actorId: meId, requestId: crypto.randomUUID(), expectedCurrency: entryCurrency,
        title: deleting ? baseExpense!.title : expenseTitle(title),
        amountCents: deleting ? baseExpense!.amountCents : cents,
        paidBy: deleting ? baseExpense!.paidBy : payer,
        memberIds: deleting ? baseExpense!.shares.map((share) => share.memberId) : ordered,
        itemId: item?.id ?? null,
        ...(baseExpense && { operation: deleting ? "delete" as const : "update" as const,
          expenseId: baseExpense.id, revision: baseExpense.revision }),
        ...(deleting && isOrganizer && { confirmFormerBalances: true }),
        ...(!deleting && custom && { customShares: allocations.shares }),
      };
      try { storeRequest(request); }
      catch {
        const message = "This browser could not store the request for safe recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      const result = await writeExpense(request);
      if (result.ok || !retry) storeRequest(null);
      if (!result.ok) {
        setError(result.error.message);
        if (!retry && result.error.code === "conflict" && baseExpense) setConflict(true);
        if (["invalid", "forbidden", "conflict", "not_found"].includes(result.error.code)) router.refresh();
      }
      return result;
    }, () => {
      const operation = retry?.operation ?? (deleting ? "delete" : baseExpense ? "update" : undefined);
      return onSuccess.writeExpense(tripId, operation);
    });
  }

  const moneyHref = `/trips/${tripId}/money`;
  return (
    <>
      <ScreenHeader backHref={moneyHref} backLabel="Back to Money" title={editing ? "Edit a cost" : "Record a cost"} />
      <main className="flex flex-1 flex-col gap-4 px-5 pb-5">
        {error && <p role="alert" className="text-sm text-owe">{error}</p>}
        {pending ? (
          <section className="grid gap-3 rounded-2xl border border-line p-4">
            <h2 className="font-semibold">Confirm {pending.operation === "delete" ? "deletion of " : pending.operation === "update" ? "changes to " : ""}“{pending.title}” · {formatMoney(pending.amountCents, pending.expectedCurrency ?? currency)}</h2>
            <p role="status" className="text-sm text-muted">
              {saving ? "Checking the request…" : canRetry
                ? "This change may already have been applied. Check Money or retry the same request."
                : "Only the original profile with active trip membership can confirm this change. Check Money to review the available history."}
            </p>
            {canRetry && <button type="button" disabled={saving} onClick={() => void save(pending)}
              className="min-h-11 rounded-xl bg-ink px-3 font-semibold text-white">Retry this cost</button>}
            <Link href={moneyHref} className="min-h-10 font-semibold text-brand">Check Money</Link>
            <button type="button" disabled={saving} className="min-h-10 text-sm font-semibold"
              onClick={() => {
                if (window.confirm("Dismiss recovery for this request? Any change already applied will remain in effect.")) storeRequest(null);
              }}>Dismiss recovery</button>
          </section>
        ) : (!canWrite && !baseExpense) || missingItem || (editing && !baseExpense) ? (
          <p role="status" className="text-sm text-muted">{editing || missingItem ? "This expense or itinerary item is no longer available." : "Recording costs is available to active trip members in live trips."}</p>
        ) : (
        <>
        {currencyChanged && <div className="grid gap-2 text-sm text-owe">
          <p role="alert">The trip now uses {currency}. Re-enter the cost using the new currency.</p>
          <button type="button" className="min-h-11 text-left font-semibold" onClick={() => {
            setDigits("");
            setAmounts({});
            setEntryCurrency(currency);
          }}>Clear amounts and use {currency}</button>
        </div>}
        <fieldset disabled={saving || !canWrite || currencyChanged} className="flex flex-1 flex-col gap-4">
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
            {formatMoney(cents, entryCurrency)}
          </output>
          {item?.estimatedCents ? (
            <span className="text-sm text-muted">Estimated {formatMoney(item.estimatedCents, currency)}</span>
          ) : null}
          <span className="mt-1 rounded-full bg-brand-soft px-3 py-1 text-sm font-semibold text-brand-ink">
            {custom ? "Custom split" : ordered.length === 0
              ? "Choose who it’s for"
              : cents === 0
                ? `Split between ${ordered.length}`
                : !shares.length ? "Review the split"
                : lowestShare === highestShare
                  ? `${formatMoney(lowestShare, entryCurrency)} each · ${ordered.length} people`
                  : `${formatMoney(lowestShare, entryCurrency)}–${formatMoney(highestShare, entryCurrency)} per person · ${ordered.length} people`}
          </span>
        </div>

        {stale && (
          <section aria-label="Latest expense" className="grid gap-2 rounded-2xl border-2 border-owe p-4">
            <p role="alert" className="font-semibold">{expense ? "This cost changed. Review the latest version before saving." : "This cost was deleted. Your draft is still here."}</p>
            {expense && <>
              <p>{expense.title} · {formatMoney(expense.amountCents, currency)} · Paid by {name(expense.paidBy)}</p>
              <ul>{expense.shares.map((share) => <li key={share.memberId}>
                {name(share.memberId)} · {formatMoney(share.shareCents, currency)}
              </li>)}</ul>
              {newerVersion && <button type="button" className="min-h-10 text-left font-semibold text-brand"
                onClick={() => { setBaseExpense(expense); setConflict(false); setConfirmingDelete(false); setError(""); }}>
                Keep my draft against this version
              </button>}
            </>}
          </section>
        )}
        <fieldset className="flex flex-wrap gap-2">
          <legend className="text-sm font-semibold">Split method</legend>
          <button type="button" aria-pressed={!custom} disabled={locked.length > 0}
            className="min-h-11 rounded-xl border px-3 aria-pressed:bg-brand-soft" onClick={() => setCustom(false)}>Equal</button>
          <button type="button" aria-pressed={custom}
            className="min-h-11 rounded-xl border px-3 aria-pressed:bg-brand-soft" onClick={() => {
              if (!Object.keys(amounts).length) setAmounts(Object.fromEntries(shares.map((share) =>
                [share.memberId, (share.shareCents / 100).toFixed(2)])));
              setCustom(true);
            }}>Custom</button>
          {locked.length > 0 && <p className="w-full text-sm text-muted">Former members’ shares stay fixed. You can keep the existing equal shares or use a custom split to change costs.</p>}
        </fieldset>
        {needsReview && (
          <section aria-label="Review the expense split" className="grid gap-2 rounded-2xl border-2 border-owe p-4">
            <p role="alert" className="font-semibold">Trip membership changed. Review the split before saving.</p>
            {roster.unavailablePayer && <p>Choose a new payer. The previous payer is no longer active.</p>}
            {lockedChanged && <p>Keep former members’ original amounts in a custom split.</p>}
            {roster.unavailableMembers.length > 0 && <p>
              {roster.unavailableMembers.length === 1 ? "One selected person is" : `${roster.unavailableMembers.length} selected people are`} no longer active.
            </p>}
            <button type="button" className="min-h-10 text-left font-semibold text-brand"
              onClick={() => {
                setInSplit([...new Set([...roster.eligibleSelection, ...locked.map((share) => share.memberId)])]);
                if (locked.length) {
                  setCustom(true);
                  setAmounts((previous) => ({ ...previous, ...Object.fromEntries(locked.map((share) =>
                    [share.memberId, (share.shareCents / 100).toFixed(2)])) }));
                }
                if (roster.unavailablePayer) setPayer("");
              }}>Review updated split</button>
          </section>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Paid by</legend>
          {!canRemove && <p className="text-sm text-muted">Ask the active payer or an organizer to remove someone from this cost.</p>}
          {protectedChange && <p role="alert" className="text-sm text-owe">Only the active payer or an organizer can remove a participant or reduce their recorded share to zero.</p>}
          {!canReassignPayer && <p className="text-sm text-muted">Only the current active payer or an organizer can change who paid.</p>}
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5">
            {payerOptions.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={payer === m.id}
                onClick={() => setPayer(m.id)}
                disabled={needsReview || (!canReassignPayer && m.id !== baseExpense?.paidBy)}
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
                  disabled={needsReview || (!canRemove && !!baseExpense?.shares.some((share) => share.memberId === m.id))}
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

        {custom && (
          <fieldset className="grid gap-2">
            <legend className="font-semibold">Custom amounts</legend>
            {ordered.map((id) => <label key={id} className="flex items-center justify-between gap-3">
              <span>{name(id)}{locked.some((share) => share.memberId === id) ? " · recorded share" : ""}</span>
              <input inputMode="decimal" aria-label={`Share for ${name(id)}`} className="w-28 rounded-xl border px-3 py-2 text-right"
                value={amounts[id] ?? ""} readOnly={locked.some((share) => share.memberId === id)}
                onChange={(event) => setAmounts({ ...amounts, [id]: event.target.value })} />
            </label>)}
            <p role="status">Allocated {formatMoney(allocations.allocated, currency)} · {allocations.allocated <= cents
              ? `Remaining ${formatMoney(cents - allocations.allocated, currency)}`
              : `Over by ${formatMoney(allocations.allocated - cents, currency)}`}</p>
            {!allocations.valid && <p className="text-sm text-muted">Enter a valid amount for each person. A share can be zero.</p>}
        </fieldset>
        )}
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
        {baseExpense && canWrite && involvesFormerMembers && !isOrganizer && (
          <p className="text-sm text-muted">Only an active organizer can delete a cost involving former members.</p>
        )}
        {baseExpense && canDelete && !stale && (
          confirmingDelete ? (
            <section aria-label="Confirm expense deletion" className="grid gap-2 rounded-xl border border-owe p-3">
              <p>Deleting this cost changes members’ balances. The itinerary item and any recorded settlements stay in place.</p>
              {isOrganizer && <p>{involvesFormerMembers
                ? "This also changes former members’ balances by removing what they paid or owed for this cost."
                : "If a former member paid or owes part of this cost, deleting it also changes their balance."}</p>}
              <button type="button" className="min-h-11 font-semibold text-owe" onClick={() => void save(undefined, true)}>Delete cost permanently</button>
              <button type="button" className="min-h-11" onClick={() => setConfirmingDelete(false)}>Keep cost</button>
            </section>
          ) : <button type="button" className="min-h-11 font-semibold text-owe" onClick={() => setConfirmingDelete(true)}>Delete cost</button>
        )}
        </fieldset>
        </>
        )}
      </main>
    </>
  );
}
