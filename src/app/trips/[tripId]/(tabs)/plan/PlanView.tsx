"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AvatarStack } from "@/components/ui/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon, ITEM_TYPE_STYLE } from "@/components/ui/Icon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useMutation } from "@/components/useMutation";
import { setParticipation, writeItem, type Item, type ItemInput, type Trip, type TripExpense } from "@/lib/api";
import { itineraryCalendar } from "@/lib/api/itinerary-calendar";
import { attemptItemRequest, itemRequestOperation, restorePendingItemRequest, type PendingItemRequest } from "@/lib/api/item-request";
import { safeItemUrl } from "@/lib/api/item-input";
import { ItemDialog } from "./ItemDialog";
import { PendingItemChange } from "./PendingItemChange";
import { onSuccess } from "@/lib/api/effects";
import { appliesToItem } from "@/lib/catchUp";
import { shareOf } from "@/lib/balances";
import { estimateShares, isEveryone, participantsFor } from "@/lib/budget";
import { dayParts, formatDay, formatMoney, formatTime } from "@/lib/format";

const UNSCHEDULED = "unscheduled";
const PENDING_EVENT = "itinerary-pending";
const subscribe = (callback: () => void) => {
  window.addEventListener(PENDING_EVENT, callback);
  return () => window.removeEventListener(PENDING_EVENT, callback);
};
const emptyPending = () => "";

export function PlanView({ trip, items, expenses, meId, canParticipate, canAddCost, canManage, initialDay, initialMineOnly }: {
  trip: Trip;
  items: Item[];
  expenses: TripExpense[];
  meId: string;
  canParticipate: boolean;
  canAddCost: boolean;
  canManage: boolean;
  initialDay: string | null;
  initialMineOnly: boolean;
}) {
  const { run, busy } = useMutation();
  const [participationRecovery, setParticipationRecovery] = useState<string | null>(null);
  const [selectedDay, setSelected] = useState<string | null>(initialDay);
  const calendar = useMemo(() => itineraryCalendar(trip.startDate, trip.endDate, items.map((item) => item.day), selectedDay),
    [trip.startDate, trip.endDate, items, selectedDay]);
  const { days } = calendar;
  const selected = selectedDay && (selectedDay === UNSCHEDULED || days.includes(selectedDay))
    ? selectedDay : days[0] ?? UNSCHEDULED;
  const [editor, setEditor] = useState<{ item?: Item; revision?: number; deleting: boolean } | null>(null);
  const [failure, setFailure] = useState<{ message: string; conflict: boolean } | null>(null);
  const [pendingFallback, setPendingFallback] = useState("");
  const router = useRouter();
  const storageKey = "trip-planner:itinerary:" + trip.id + ":" + meId;
  const snapshot = useCallback(() => {
    try { return sessionStorage.getItem(storageKey) ?? pendingFallback; }
    catch { return pendingFallback; }
  }, [storageKey, pendingFallback]);
  const saved = useSyncExternalStore(subscribe, snapshot, emptyPending);
  const pending = useMemo(() => restorePendingItemRequest(saved, trip.id, meId), [saved, trip.id, meId]);

  function keepPending(change: PendingItemRequest | null) {
    const value = change ? JSON.stringify(change) : "";
    setPendingFallback(value);
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The current tab can still retry if storage is unavailable.
    }
    window.dispatchEvent(new Event(PENDING_EVENT));
  }

  function send(change: PendingItemRequest, retry: boolean) {
    const { request } = change;
    void run(async () => {
      setFailure(null);
      const result = await attemptItemRequest(request, retry, writeItem, (value) => keepPending(value ? change : null));
      if (result.ok) {
        if (request.item) setSelected(request.item.day || UNSCHEDULED);
        setEditor(null);
      } else {
        setFailure({ message: result.error.message, conflict: !retry && result.error.code === "conflict" });
        if (result.error.code === "conflict" || result.error.code === "invalid" || (retry && result.error.code === "forbidden")) router.refresh();
      }
      return result;
    }, () => onSuccess.writeItem(itemRequestOperation(request)));
  }

  function openEditor(item?: Item, deleting = false) {
    setFailure(null);
    setEditor({ item, revision: item?.revision, deleting });
  }

  function abandon() {
    setFailure(null);
    keepPending(null);
    router.refresh();
  }

  function submit(input: ItemInput | null, expectedCurrency?: string) {
    const base = { tripId: trip.id, actorId: meId, requestId: crypto.randomUUID(), expectedCurrency };
    const item = editor?.item;
    if (!canManage || pending || failure?.conflict) return;
    if (item && editor?.revision !== undefined) {
      const title = input?.title ?? latest?.title ?? item.title;
      send({ request: { ...base, itemId: item.id, revision: editor.revision, item: input }, title }, false);
    } else if (!item && input) send({ request: { ...base, item: input } }, false);
  }
  const latest = editor?.item ? items.find((item) => item.id === editor.item?.id) : undefined;
  const retryPending = pending && canManage ? () => send(pending, true) : undefined;
  const [mineOnly, setMineOnly] = useState(initialMineOnly);
  const [hideIdeas, setHideIdeas] = useState(false);

  const active = trip.members.filter((m) => m.status === "active");
  const activeIds = new Set(active.map((member) => member.id));
  const organizer = active.some((member) => member.id === meId && member.role === "organizer");
  const names = new Map(trip.members.map((m) => [m.id, m.displayName]));
  const expensesByItem = useMemo(() => {
    const map = new Map<string, TripExpense[]>();
    for (const e of expenses) if (e.itemId) map.set(e.itemId, [...(map.get(e.itemId) ?? []), e]);
    return map;
  }, [expenses]);

  const filtered = items.filter((item) =>
    (!mineOnly || appliesToItem(item, activeIds, meId, expensesByItem.get(item.id) ?? []))
    && (!hideIdeas || item.status !== "proposed"),
  );
  const visible = filtered
    .filter((i) => (selected === UNSCHEDULED ? !i.day : i.day === selected))
    .sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99"));

  const countFor = (day: string) => filtered.filter((i) => (day === UNSCHEDULED ? !i.day : i.day === day)).length;

  function changeParticipation(item: Item, memberId: string | null, takingPart: boolean) {
    if (participationRecovery) return;
    void run(async () => {
      try {
        const result = await setParticipation(item.id, memberId, takingPart, meId);
        if (!result.ok && result.error.code === "conflict") setParticipationRecovery(result.error.message);
        return result;
      } catch (error) {
        setParticipationRecovery("The attendance change may have gone through. Reload Plan to check the current roster before changing attendance again.");
        throw error;
      }
    }, () => onSuccess.setParticipation(takingPart, memberId === meId));
  }

  return (
    <>
      {participationRecovery && <section aria-label="Check participation" className="rounded-xl border border-line p-3 text-sm">
        <p role="status">{participationRecovery}</p>
        <button type="button" className="min-h-10 font-semibold text-brand" onClick={() => window.location.reload()}>Reload Plan</button>
      </section>}
      {(calendar.previous || calendar.next) && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">
        <button type="button" disabled={!calendar.previous} onClick={() => setSelected(calendar.previous)}
          className="min-h-10 text-brand disabled:text-muted">Previous days</button>
        <button type="button" disabled={!calendar.next} onClick={() => setSelected(calendar.next)}
          className="min-h-10 text-brand disabled:text-muted">Next days</button>
        <label className="flex items-center gap-2">Jump to date
          <input type="date" min={calendar.first ?? undefined} max={calendar.last ?? undefined}
            className="min-h-10 rounded-xl border border-line bg-surface px-2"
            onChange={(event) => {
              if (event.target.value && event.target.validity.valid) setSelected(event.target.value);
            }} />
        </label>
      </div>}
      <div className="-mx-4 overflow-x-auto px-4">
        <div role="tablist" aria-label="Days" className="flex gap-2">
          {[...days, UNSCHEDULED].map((d) => {
            const isSel = d === selected;
            const parts = d === UNSCHEDULED ? { dow: "No date", num: "Unscheduled" } : dayParts(d);
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={isSel}
                onClick={() => setSelected(d)}
                className={`flex h-16 min-w-16 shrink-0 flex-col items-center justify-center rounded-2xl px-3 transition-colors ${
                  isSel ? "bg-ink text-white" : "border border-line bg-surface"
                }`}
              >
                <span className={`text-xs font-semibold ${isSel ? "text-white/80" : "text-muted"}`}>{parts.dow}</span>
                <span className={d === UNSCHEDULED ? "text-base font-bold" : "text-xl font-bold"}>{parts.num}</span>
                {countFor(d) > 0 && <span className="sr-only">{countFor(d)} items</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <FilterChip on={mineOnly} onClick={() => setMineOnly(!mineOnly)}>What applies to me</FilterChip>
        <Link href={`/trips/${trip.id}/catch-up`} className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-semibold text-brand">Catch up</Link>
        <FilterChip on={hideIdeas} onClick={() => setHideIdeas(!hideIdeas)}>Hide proposed</FilterChip>
      </div>

      <h2 className="sr-only">{selected === UNSCHEDULED ? "Unscheduled" : formatDay(selected)}</h2>

      {visible.length === 0 ? (
        <EmptyState title={selected === UNSCHEDULED ? "No unscheduled items" : "Nothing planned yet"}>
          {mineOnly || hideIdeas ? "Try turning off the filters." : canManage ? "Add something below, or leave it free." : "Items added by the group will appear here."}
        </EmptyState>
      ) : (
        <ol className="flex flex-col">
          {visible.map((item, i) => {
            const linked = expensesByItem.get(item.id) ?? [];
            const everyone = isEveryone(item);
            const people = participantsFor(item, activeIds);
            const amIn = people.includes(meId);
            // null = not in any of this item's costs; 0 = in them with a $0 share
            const myShares = linked.map((e) => shareOf(e, meId)).filter((v): v is number => v !== null);
            const myShare = myShares.length ? myShares.reduce((sum, v) => sum + v, 0) : null;
            // Integer-cent share of the estimate, from the same splitting engine as real costs.
            const myEstimate = linked.length ? null :
              estimateShares(item.estimatedCents, people).find((s) => s.memberId === meId)?.shareCents ?? null;
            const style = ITEM_TYPE_STYLE[item.type];
            const link = safeItemUrl(item.url);

            return (
              <li key={item.id} className="flex gap-3">
                <div className="w-14 shrink-0 pt-4 text-right text-xs font-semibold text-muted">{formatTime(item.startTime) || "Any time"}</div>
                <div className="flex w-3.5 shrink-0 flex-col items-center" aria-hidden="true">
                  <span className={`h-4 w-0.5 ${i === 0 ? "bg-transparent" : "bg-line"}`} />
                  <span className="size-3.5 shrink-0 rounded-full" style={{ backgroundColor: style.fg }} />
                  <span className={`w-0.5 flex-1 ${i === visible.length - 1 ? "bg-transparent" : "bg-line"}`} />
                </div>
                <article
                  className={`mb-3 flex min-w-0 flex-1 flex-col gap-2 rounded-2xl p-3.5 ${
                    item.status === "proposed" ? "border-2 border-dashed border-line bg-surface/60" : "border border-line bg-surface"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: style.bg, color: style.fg }}>
                        <Icon name={item.type} size={18} />
                      </span>
                      <h3 className="text-[15px] leading-snug font-semibold">{item.title}</h3>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>

                  {(item.notes || item.location) && (
                    <p className="text-sm text-muted">{[item.location, item.notes].filter(Boolean).join(" · ")}</p>
                  )}

                  {link && <a href={link} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand underline">Open link</a>}
                  <p className="text-xs text-muted">Added by {names.get(item.createdBy) ?? "Former trip member"}</p>
                  <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-2">
                    <div className="flex items-center gap-2 text-sm text-muted">
                      <div className="flex flex-col gap-1">
                        <span className="font-semibold">{everyone ? "Everyone" : people.length ? "Selected participants" : "Nobody participating"}</span>
                        {!everyone && people.length > 0 && <AvatarStack people={people.map((id) => ({ id, name: names.get(id) ?? "?" }))} max={4} />}
                        <span className="text-xs">{everyone ? "New members are included automatically." : "New members are not included automatically."}</span>
                      </div>
                    </div>
                    <CostLabel
                      linked={linked.length > 0}
                      myShare={myShare}
                      estimatedCents={item.estimatedCents}
                      myEstimate={myEstimate}
                      amIn={amIn}
                      currency={trip.currency}
                    />
                  </div>

                  {canManage && <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !!pending} onClick={() => openEditor(item)}
                      aria-label={"Edit " + item.title} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50">Edit</button>
                    <button type="button" disabled={busy || !!pending} onClick={() => openEditor(item, true)}
                      aria-label={"Delete " + item.title} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold text-owe disabled:opacity-50">Delete</button>
                  </div>}
                  {linked.length > 0 && (
                    <div className="grid gap-1">
                    <p className="text-sm text-muted">
                      Recorded so far {formatMoney(linked.reduce((total, cost) => total + cost.amountCents, 0), trip.currency)}
                      {item.estimatedCents === null ? " · No estimate entered"
                        : " · Item estimate " + formatMoney(item.estimatedCents, trip.currency)}
                    </p>
                    <ul aria-label="Recorded costs" className="space-y-1 text-sm">
                      {linked.map((cost) => (
                        <li key={cost.id} className="flex justify-between gap-2">
                          <div className="min-w-0 break-words">
                            <Link href={`/trips/${trip.id}/money#costs-heading`} className="text-brand">{cost.title}</Link>
                            {cost.createdBy !== cost.paidBy && <p className="text-xs text-muted">
                              Recorded by {names.get(cost.createdBy) ?? "a former member"}
                            </p>}
                          </div>
                          <span className="shrink-0 font-semibold">{formatMoney(cost.amountCents, trip.currency)}</span>
                        </li>
                      ))}
                    </ul>
                    </div>
                  )}
                  {(canParticipate || canAddCost) && <div className="flex gap-2">
                    {canParticipate && (
                      <button
                        type="button"
                        onClick={() => changeParticipation(item, meId, !amIn)}
                        disabled={busy || !!participationRecovery}
                        className={`h-10 rounded-xl px-3.5 text-sm font-semibold disabled:opacity-60 ${amIn ? "bg-brand-soft text-brand-ink" : "bg-ink text-white"}`}
                      >
                        {amIn ? "I’m out" : "I’m in"}
                      </button>
                    )}
                    {canAddCost && (
                      <Link
                        href={`/trips/${trip.id}/add-cost?item=${item.id}`}
                        className="flex h-10 items-center rounded-xl border border-line px-3.5 text-sm font-semibold"
                      >
                        {linked.length ? "Record another cost" : "Record what was paid"}
                      </Link>
                    )}
                  </div>}
                  {canParticipate && (organizer || item.createdBy === meId) && (
                    <details className="rounded-xl border border-line px-3 text-sm">
                      <summary className="cursor-pointer py-2 font-semibold">Manage participants</summary>
                      <div className="flex flex-col gap-1 pb-3">
                        {active.map((member) => <label key={member.id} className="flex min-h-9 items-center gap-2">
                          <input type="checkbox" checked={people.includes(member.id)} disabled={busy || !!participationRecovery}
                            onChange={(event) => changeParticipation(item, member.id, event.target.checked)} />
                          {member.displayName}
                        </label>)}
                        {!everyone && <button type="button" disabled={busy || !!participationRecovery} onClick={() => changeParticipation(item, null, true)}
                          className="min-h-10 self-start font-semibold text-brand disabled:opacity-60">Set to Everyone</button>}
                      </div>
                    </details>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      )}

      {pending && !editor && <PendingItemChange pending={pending} busy={busy} retry={retryPending} abandon={abandon} />}
      {canManage && <button type="button" disabled={busy || !!pending} onClick={() => openEditor()}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line font-semibold text-brand disabled:opacity-50">
        <Icon name="plus" size={18} /> Add item
      </button>}
      {editor && (canManage || pending) && <ItemDialog item={editor.item} currency={trip.currency} deleting={editor.deleting}
        day={selected === UNSCHEDULED ? undefined : selected} close={() => setEditor(null)} submit={submit}
        busy={busy} pending={pending} failure={failure}
        retry={retryPending} abandon={abandon}
        latest={latest} reviewLatest={() => router.refresh()}
        useLatest={latest?.revision !== undefined && latest.revision !== editor.revision ? () => {
          setEditor({ ...editor, revision: latest.revision });
          setFailure(null);
        } : undefined} />}
      {canAddCost && <Link
        href={`/trips/${trip.id}/add-cost`}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line font-semibold text-brand"
      >
        <Icon name="plus" size={18} /> Add a cost
      </Link>}
    </>
  );
}

/**
 * Four different situations, shown differently:
 * paid (an expense exists), free (estimate is 0), estimated, and not estimated yet (null).
 */
function CostLabel({
  linked,
  myShare,
  estimatedCents,
  myEstimate,
  amIn,
  currency,
}: {
  linked: boolean;
  myShare: number | null;
  estimatedCents: number | null;
  myEstimate: number | null;
  amIn: boolean;
  currency: string;
}) {
  if (linked) {
    return myShare !== null ? (
      <span className="text-right">
        <span className="block text-sm font-bold">{formatMoney(myShare, currency)}</span>
        <span className="block text-[11px] text-muted">your recorded share</span>
      </span>
    ) : (
      <span className="text-sm text-muted">Recorded cost · no share</span>
    );
  }
  if (estimatedCents === 0) return <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-ink">Free</span>;
  if (estimatedCents === null) return <span className="text-sm text-muted italic">Cost not estimated</span>;
  if (!amIn) return <span className="text-sm text-muted">~{formatMoney(estimatedCents, currency)} total</span>;
  return (
    <span className="text-right">
      <span className="block text-sm font-bold">~{formatMoney(myEstimate ?? 0, currency)}</span>
      <span className="block text-[11px] text-muted">your estimate</span>
    </span>
  );
}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${on ? "bg-brand text-white" : "border border-line bg-surface"}`}
    >
      {on && <Icon name="check" size={16} />}
      {children}
    </button>
  );
}
