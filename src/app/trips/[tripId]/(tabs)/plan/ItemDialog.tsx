"use client";

import { useEffect, useId, useRef, useState } from "react";
import { STATUS_LABEL } from "@/components/ui/StatusBadge";
import type { Item, ItemInput } from "@/lib/api";
import type { PendingItemRequest } from "@/lib/api/item-request";
import { PendingItemChange } from "./PendingItemChange";
import { checkItem, ITEM_STATUSES, ITEM_TYPES } from "@/lib/api/item-input";
import { parseToCents } from "@/lib/money";

const field = "min-h-11 w-full rounded-xl border border-line bg-surface p-3 text-ink";
const primary = "min-h-11 rounded-xl bg-ink px-4 font-semibold text-white";

export function ItemDialog({ item, day, currency, deleting, close, submit, busy, pending, failure, retry, abandon, latest, reviewLatest, useLatest }: {
  item?: Item;
  day?: string;
  currency: string;
  deleting: boolean;
  close: () => void;
  submit: (input: ItemInput | null, expectedCurrency?: string) => void;
  busy: boolean;
  pending: PendingItemRequest | null;
  failure: { message: string; conflict: boolean } | null;
  retry?: () => void;
  abandon: () => void;
  latest?: Item;
  reviewLatest: () => void;
  useLatest?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState("");
  const [entryCurrency, setEntryCurrency] = useState(currency);
  const [estimate, setEstimate] = useState(() => item?.estimatedCents == null ? "" : (item.estimatedCents / 100).toFixed(2));
  const currencyChanged = entryCurrency !== currency;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending || failure?.conflict || (!deleting && currencyChanged)) return;
    setError("");
    if (deleting) {
      submit(null);
      return;
    }
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? "");
    const cost = get("cost").trim();
    const estimatedCents = cost ? parseToCents(cost) : null;
    const input: ItemInput = {
      title: get("title"), type: get("type") as ItemInput["type"], status: get("status") as ItemInput["status"],
      day: get("day"), startTime: get("time"), location: get("location"), url: get("url"),
      notes: get("notes"), estimatedCents,
    };
    const invalid = cost && estimatedCents === null ? "Enter an estimated cost with up to two decimal places." : checkItem(input);
    if (invalid) {
      setError(invalid);
      return;
    }
    submit(input, entryCurrency);
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}
      className="fixed inset-x-0 bottom-0 m-0 mx-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-surface p-5 pb-8 text-ink backdrop:bg-ink/40">
      <form noValidate onSubmit={save} className="flex flex-col gap-3">
        <h2 id={titleId} className="font-display text-xl font-bold">
          {deleting ? "Delete itinerary item?" : item ? "Edit itinerary item" : "Add itinerary item"}
        </h2>
        <fieldset disabled={busy || !!pending} className="flex min-w-0 flex-col gap-3">
        {deleting ? (
          <p className="text-sm text-muted">Remove {latest?.title ?? item?.title} from the plan? Any linked expenses will stay in Money as standalone costs.</p>
        ) : (
          <>
            <label className="text-sm font-semibold">Title<input name="title" className={field} defaultValue={item?.title} required /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-sm font-semibold">Type<select name="type" className={field} defaultValue={item?.type ?? "activity"}>
                {ITEM_TYPES.map((type) => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}
              </select></label>
              <label className="text-sm font-semibold">Status<select name="status" className={field} defaultValue={item?.status ?? "proposed"}>
                {ITEM_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
              </select></label>
              <label className="text-sm font-semibold">Date<input name="day" type="date" className={field} defaultValue={item ? item.day ?? "" : day} /></label>
              <label className="text-sm font-semibold">Time<input name="time" type="time" className={field} defaultValue={item?.startTime ?? ""} /></label>
            </div>
            <label className="text-sm font-semibold">Location<input name="location" className={field} defaultValue={item?.location ?? ""} /></label>
            <label className="text-sm font-semibold">Link<input name="url" type="url" className={field} defaultValue={item?.url ?? ""} /></label>
            <label className="text-sm font-semibold">Notes<textarea name="notes" className={field} defaultValue={item?.notes ?? ""} /></label>
            <label className="text-sm font-semibold">Estimated cost ({entryCurrency})<input name="cost" inputMode="decimal" className={field}
              value={estimate} onChange={(event) => setEstimate(event.target.value)} /></label>
            {currencyChanged && <div className="text-sm text-owe">
              <p role="alert">The trip now uses {currency}. Review and re-enter the estimate.</p>
              <button type="button" className="min-h-11 font-semibold" onClick={() => {
                setEstimate("");
                setEntryCurrency(currency);
              }}>Clear estimate and use {currency}</button>
            </div>}
          </>
        )}
        </fieldset>
        {(error || failure) && <p role="alert" className="text-sm text-owe">{error || failure?.message}</p>}
        {failure?.conflict && <section className="rounded-xl border border-line p-3 text-sm">
          <p className="font-semibold">Review the latest item</p>
          {latest ? (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-words">
              {Object.entries({
                Title: latest.title, Type: latest.type, Status: STATUS_LABEL[latest.status],
                Date: latest.day, Time: latest.startTime, Location: latest.location, Link: latest.url,
                Notes: latest.notes, Estimate: latest.estimatedCents == null ? null : (latest.estimatedCents / 100).toFixed(2) + " " + currency,
              }).map(([label, value]) => <div key={label} className="contents"><dt className="font-semibold">{label}</dt><dd>{value ?? "—"}</dd></div>)}
            </dl>
          ) : <p>This item is no longer in the plan. You can copy your draft before closing.</p>}
          {useLatest ? <button type="button" onClick={useLatest} className="mt-2 min-h-11 font-semibold text-brand">
            {deleting ? "Use latest for deletion" : "Keep my draft against the latest version"}
          </button> : latest && <button type="button" onClick={reviewLatest} className="mt-2 min-h-11 font-semibold text-brand">Refresh latest item</button>}
        </section>}
        {pending && <PendingItemChange pending={pending} busy={busy} retry={retry} abandon={abandon} />}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} disabled={busy} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Cancel</button>
          <button type="submit" disabled={busy || !!pending || !!failure?.conflict || (!deleting && currencyChanged)} className={primary + " disabled:opacity-50"}>{busy ? "Saving…" : deleting ? "Delete item" : "Save item"}</button>
        </div>
      </form>
    </dialog>
  );
}
