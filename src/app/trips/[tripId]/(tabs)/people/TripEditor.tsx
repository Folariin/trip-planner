"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@/components/useMutation";
import { updateTrip } from "@/lib/api";
import { restoreTripEdit, type TripEditRequest } from "@/lib/api/trip-edit-request";
import { TRIP_CURRENCIES, validateTrip } from "@/lib/api/trip-input";
import type { NewTrip, Trip } from "@/lib/api/types";

const changed = "trip-edit-request-changed";
const empty = () => "";
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  return () => window.removeEventListener(changed, listener);
}
const details = (trip: Trip): NewTrip => ({
  name: trip.name, destination: trip.destination ?? "", startDate: trip.startDate ?? "",
  endDate: trip.endDate ?? "", currency: trip.currency,
});

export function TripEditor({ trip, actorId, active }: { trip: Trip; actorId: string; active: boolean }) {
  const router = useRouter();
  const key = `trip-edit-request:${trip.id}:${actorId}`;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, empty);
  const pending = restoreTripEdit(raw, trip.id, actorId);
  const [draft, setDraft] = useState<NewTrip | null>(null);
  const [revision, setRevision] = useState<number>();
  const [error, setError] = useState("");
  const { run, busy } = useMutation();
  const stale = draft && revision !== trip.revision;

  function store(request: TripEditRequest | null) {
    if (request) sessionStorage.setItem(key, JSON.stringify(request));
    else sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(changed));
  }

  async function submit(request: TripEditRequest, retry = false) {
    setError("");
    const saved = await run(async () => {
      try { store(request); } catch {
        const message = "This browser cannot store the request for recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      const result = await updateTrip(request);
      if (result.ok || !retry || result.error.code === "conflict") store(null);
      if (!result.ok && retry && result.error.code === "conflict" && active) {
        setDraft(request.input);
        setRevision(request.revision);
      }
      if (!result.ok) {
        setError(result.error.message);
        router.refresh();
      }
      return result;
    }, () => ({ message: "Trip details saved", refresh: true }));
    if (saved) setDraft(null);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !draft || !revision || stale || pending) return;
    const checked = validateTrip(draft);
    const problem = checked.nameError || checked.destinationError || checked.dateError || checked.currencyError;
    if (problem) { setError(problem); return; }
    void submit({ tripId: trip.id, actorId, requestId: crypto.randomUUID(), revision, input: checked.input });
  }

  if (!active && !pending) return null;

  const inputClass = "min-h-11 w-full rounded-xl border border-line bg-surface px-3";
  const actionClass = "min-h-11 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50";

  return (
    <section aria-labelledby="trip-edit-heading" className="grid gap-3 rounded-2xl border border-line bg-surface p-4">
      <h2 id="trip-edit-heading" className="font-bold">Trip details</h2>
      {error && <p role="alert" className="text-sm text-owe">{error}</p>}
      {pending ? (
        <div className="grid gap-2">
          <p className="font-semibold">Unresolved edit to {pending.input.name}</p>
          <p className="text-sm">The edit may already be saved. Retry the original request to check. You can also dismiss recovery and check the current details.</p>
          <button type="button" className={actionClass} disabled={busy} onClick={() => void submit(pending, true)}>Retry trip edit</button>
          <button type="button" className={actionClass} disabled={busy} onClick={() => {
            if (window.confirm("Dismiss this request? Any edit already saved will remain.")) {
              store(null);
              setDraft(active ? pending.input : null);
              setRevision(pending.revision);
              router.refresh();
            }
          }}>Dismiss recovery</button>
        </div>
      ) : active && !draft ? (
        <button type="button" className={actionClass} disabled={!trip.revision} onClick={() => {
          setError("");
          setRevision(trip.revision);
          setDraft(details(trip));
        }}>Edit trip</button>
      ) : active && draft && (
        <form onSubmit={save} className="grid gap-3">
          <label className="grid gap-1 text-sm">Trip name
            <input className={inputClass} required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Destination
            <input className={inputClass} value={draft.destination ?? ""} onChange={(e) => setDraft({ ...draft, destination: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Start date
            <input className={inputClass} type="date" aria-describedby="trip-edit-dates" value={draft.startDate ?? ""} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">End date
            <input className={inputClass} type="date" aria-describedby="trip-edit-dates" value={draft.endDate ?? ""} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
          </label>
          <p id="trip-edit-dates" className="text-sm text-muted">Items keep their scheduled dates, including dates outside the updated trip range. Find them in Plan.</p>
          <label className="grid gap-1 text-sm">Currency
            <select className={inputClass} aria-describedby="trip-edit-currency" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })}>
              {TRIP_CURRENCIES.map((currency) => <option key={currency}>{currency}</option>)}
            </select>
          </label>
          <p id="trip-edit-currency" className="text-sm text-muted">Currency can change while there are no estimates and no recorded expenses or payments. Existing estimates and recorded money keep their original currency.</p>
          {stale && <div role="status" className="grid gap-2 rounded-xl border border-brand p-3 text-sm">
            <p className="font-semibold">Someone changed the trip. Review the current details before saving your draft.</p>
            <dl>
              <dt>Name</dt><dd>{trip.name}</dd>
              <dt>Destination</dt><dd>{trip.destination || "None"}</dd>
              <dt>Dates</dt><dd>{trip.startDate || "No start date"} through {trip.endDate || "no end date"}</dd>
              <dt>Currency</dt><dd>{trip.currency}</dd>
            </dl>
            <button type="button" className={actionClass} onClick={() => {
              setRevision(trip.revision);
              setError("");
            }}>Keep my draft against these details</button>
            <button type="button" className={actionClass} onClick={() => {
              setRevision(trip.revision);
              setDraft(details(trip));
              setError("");
            }}>Use current details instead</button>
          </div>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={actionClass} disabled={busy || !!stale}>{busy ? "Saving…" : "Save trip details"}</button>
            <button type="button" className={actionClass} disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
