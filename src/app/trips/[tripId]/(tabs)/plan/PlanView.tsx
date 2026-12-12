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
import { safeItemUrl, type ItemMutation } from "@/lib/api/item-input";
import { ItemDialog } from "./ItemDialog";
import { onSuccess } from "@/lib/api/effects";
import { shareOf, splitEvenly } from "@/lib/balances";
import { dayParts, daysBetween, formatDay, formatMoney, formatTime } from "@/lib/format";

const UNSCHEDULED = "unscheduled";
const PENDING_EVENT = "itinerary-pending";
const subscribe = (callback: () => void) => {
  window.addEventListener(PENDING_EVENT, callback);
  return () => window.removeEventListener(PENDING_EVENT, callback);
};
const emptyPending = () => "";

export function PlanView({ trip, items, expenses, meId, canParticipate, canAddCost, canManage }: {
  trip: Trip;
  items: Item[];
  expenses: TripExpense[];
  meId: string;
  canParticipate: boolean;
  canAddCost: boolean;
  canManage: boolean;
}) {
  const { run, busy } = useMutation();
  const days = useMemo(() => [...new Set([
    ...daysBetween(trip.startDate, trip.endDate),
    ...items.flatMap((item) => item.day ? [item.day] : []),
  ])].sort(), [trip.startDate, trip.endDate, items]);
  const [selectedDay, setSelected] = useState<string | null>(null);
  const selected = selectedDay && (selectedDay === UNSCHEDULED || days.includes(selectedDay))
    ? selectedDay : days[0] ?? UNSCHEDULED;
  const [editor, setEditor] = useState<{ item?: Item; deleting: boolean } | null>(null);
  const [pendingFallback, setPendingFallback] = useState("");
  const router = useRouter();
  const storageKey = "trip-planner:itinerary:" + trip.id + ":" + meId;
  const snapshot = useCallback(() => {
    try { return sessionStorage.getItem(storageKey) ?? pendingFallback; }
    catch { return pendingFallback; }
  }, [storageKey, pendingFallback]);
  const saved = useSyncExternalStore(subscribe, snapshot, emptyPending);
  const pending = useMemo(() => {
    try {
      const request = JSON.parse(saved) as ItemMutation;
      return request.tripId === trip.id && request.actorId === meId ? request : null;
    } catch { return null; }
  }, [saved, trip.id, meId]);

  function keepPending(request: ItemMutation | null) {
    const value = request ? JSON.stringify(request) : "";
    setPendingFallback(value);
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The current tab can still retry if storage is unavailable.
    }
    window.dispatchEvent(new Event(PENDING_EVENT));
  }

  function send(request: ItemMutation) {
    void run(async () => {
      keepPending(request);
      const result = await writeItem(request);
      keepPending(null);
      if (!result.ok && result.error.code === "conflict") router.refresh();
      return result;
    }, request.itemId
      ? request.item ? onSuccess.updateItem : onSuccess.deleteItem
      : () => onSuccess.createItem(trip.id));
  }

  function submit(input: ItemInput | null) {
    const base = { tripId: trip.id, actorId: meId, requestId: crypto.randomUUID() };
    const item = editor?.item;
    if (item && item.revision === undefined) return;
    if (input?.day) setSelected(input.day);
    else if (input) setSelected(UNSCHEDULED);
    setEditor(null);
    if (item && item.revision !== undefined) send({ ...base, itemId: item.id, revision: item.revision, item: input });
    else if (input) send({ ...base, item: input });
  }
  const [mineOnly, setMineOnly] = useState(false);
  const [hideIdeas, setHideIdeas] = useState(false);

  const active = trip.members.filter((m) => m.status === "active");
  const names = new Map(trip.members.map((m) => [m.id, m.displayName]));
  const expensesByItem = useMemo(() => {
    const map = new Map<string, TripExpense[]>();
    for (const e of expenses) if (e.itemId) map.set(e.itemId, [...(map.get(e.itemId) ?? []), e]);
    return map;
  }, [expenses]);

  const appliesToMe = (item: Item) =>
    item.participantIds.length === 0 ||
    item.participantIds.includes(meId) ||
    (expensesByItem.get(item.id) ?? []).some((e) => e.shares.some((s) => s.memberId === meId));

  const visible = items
    .filter((i) => (selected === UNSCHEDULED ? !i.day : i.day === selected))
    .filter((i) => !mineOnly || appliesToMe(i))
    .filter((i) => !hideIdeas || i.status !== "proposed")
    .sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99"));

  const countFor = (day: string) => items.filter((i) => (day === UNSCHEDULED ? !i.day : i.day === day)).length;

  function toggleIn(item: Item, takingPart: boolean) {
    void run(() => setParticipation(item.id, meId, takingPart), () => onSuccess.setParticipation(takingPart));
  }

  return (
    <>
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
            const people = item.participantIds.length ? item.participantIds : active.map((m) => m.id);
            const amIn = people.includes(meId);
            // null = not in any of this item's costs; 0 = in them with a $0 share
            const myShares = linked.map((e) => shareOf(e, meId)).filter((v): v is number => v !== null);
            const myShare = myShares.length ? myShares.reduce((sum, v) => sum + v, 0) : null;
            // Integer-cent share of the estimate, from the same splitting engine as real costs.
            const myEstimate =
              item.estimatedCents && amIn ? splitEvenly(item.estimatedCents, people).find((s) => s.memberId === meId)!.shareCents : null;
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
                      {item.participantIds.length === 0 ? (
                        <span>Everyone</span>
                      ) : (
                        <AvatarStack people={item.participantIds.map((id) => ({ id, name: names.get(id) ?? "?" }))} max={4} />
                      )}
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
                    <button type="button" disabled={busy || !!pending} onClick={() => setEditor({ item, deleting: false })}
                      aria-label={"Edit " + item.title} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50">Edit</button>
                    <button type="button" disabled={busy || !!pending} onClick={() => setEditor({ item, deleting: true })}
                      aria-label={"Delete " + item.title} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold text-owe disabled:opacity-50">Delete</button>
                  </div>}
                  {(canParticipate || canAddCost) && <div className="flex gap-2">
                    {canParticipate && item.participantIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleIn(item, !amIn)}
                        disabled={busy}
                        className={`h-10 rounded-xl px-3.5 text-sm font-semibold disabled:opacity-60 ${amIn ? "bg-brand-soft text-brand-ink" : "bg-ink text-white"}`}
                      >
                        {amIn ? "You’re in · Leave" : "I’m in"}
                      </button>
                    )}
                    {canAddCost && linked.length === 0 && (
                      <Link
                        href={`/trips/${trip.id}/add-cost?item=${item.id}`}
                        className="flex h-10 items-center rounded-xl border border-line px-3.5 text-sm font-semibold"
                      >
                        Record what was paid
                      </Link>
                    )}
                  </div>}
                </article>
              </li>
            );
          })}
        </ol>
      )}

      {canManage && pending && (
        <section aria-label="Pending itinerary change" className="rounded-xl border border-line p-3 text-sm">
          <p role="status">{busy ? "Saving your itinerary change…" : "This change may already have been saved. Retry the same request to confirm it."}</p>
          {!busy && <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" onClick={() => send(pending)} className="min-h-10 font-semibold text-brand">Retry change</button>
            <button type="button" onClick={() => { keepPending(null); router.refresh(); }} className="min-h-10 font-semibold text-muted">Dismiss and refresh</button>
          </div>}
        </section>
      )}
      {canManage && <button type="button" disabled={busy || !!pending} onClick={() => setEditor({ deleting: false })}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line font-semibold text-brand disabled:opacity-50">
        <Icon name="plus" size={18} /> Add item
      </button>}
      {editor && <ItemDialog item={editor.item} currency={trip.currency} deleting={editor.deleting}
        day={selected === UNSCHEDULED ? undefined : selected} close={() => setEditor(null)} submit={submit} />}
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
        <span className="block text-[11px] text-muted">{myShare === 0 ? "you’re in, $0 share" : "your share, paid"}</span>
      </span>
    ) : (
      <span className="text-sm text-muted">Paid · not in it</span>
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
