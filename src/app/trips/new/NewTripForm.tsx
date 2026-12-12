"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { NameSheet } from "@/components/NameSheet";
import { useMutation } from "@/components/useMutation";
import { createTrip, isDemoMode, type NewTrip } from "@/lib/api";
import { TRIP_CURRENCIES, validateTrip } from "@/lib/api/trip-input";
import {
  decodeTripRequest, emptyTripRequestSnapshot, saveTripRequest, subscribeToTripRequest,
  tripRequestSnapshot, type TripCreationRequest,
} from "@/lib/api/trip-request";
import { onSuccess } from "@/lib/api/effects";

const field = "h-12 w-full rounded-2xl border-2 border-line bg-surface px-4 text-base outline-none focus:border-brand";

export function NewTripForm({ profileStatus, defaultCurrency }: {
  profileStatus: "known" | "missing" | "unavailable";
  defaultCurrency: string;
}) {
  const { run, busy: saving } = useMutation();
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [touched, setTouched] = useState(false);
  const [askingName, setAskingName] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [confirmingAbandon, setConfirmingAbandon] = useState(false);
  const [recoveryNote, setRecoveryNote] = useState<string | null>(null);
  const created = useRef(false);
  const rawRequest = useSyncExternalStore(subscribeToTripRequest, tripRequestSnapshot, emptyTripRequestSnapshot);
  const pending = isDemoMode() ? null : decodeTripRequest(rawRequest);
  const { input, nameError, dateError, destinationError, currencyError } = validateTrip({ name, destination, startDate, endDate, currency });

  async function submit(draft: NewTrip, saved?: TripCreationRequest) {
    setRecoveryNote(null);
    await run(async () => {
      const result = await createTrip(draft, saved?.id ?? crypto.randomUUID(), {
        ownerId: saved?.ownerId,
        onAttempt: saveTripRequest,
      });
      if (result.ok) {
        created.current = true;
        saveTripRequest(null);
      } else if (!saved && result.error.code === "profile_required") {
        saveTripRequest(null);
        setAskingName(true);
      } else if (!saved && result.error.code === "invalid") {
        saveTripRequest(null);
      } else if (saved || decodeTripRequest(tripRequestSnapshot())) {
        setRecoveryNote(result.error.message);
      }
      return result;
    }, onSuccess.createTrip);
  }

  function abandonRequest() {
    setName("");
    setDestination("");
    setStartDate("");
    setEndDate("");
    setCurrency(defaultCurrency);
    setTouched(false);
    setConfirmingAbandon(false);
    setRecoveryNote(null);
    saveTripRequest(null);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || askingName || created.current) return;
    const saved = isDemoMode() ? null : decodeTripRequest(tripRequestSnapshot());
    setTouched(true);
    if (!saved && (nameError || dateError || destinationError || currencyError)) return;
    if (isDemoMode()) {
      void run(() => createTrip(input, ""), onSuccess.createTrip);
      return;
    }
    if (saved) void submit(saved.draft, saved);
    else if (profileStatus === "missing" && !profileSaved) setAskingName(true);
    else void submit(input);
  }

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="flex flex-1 flex-col gap-5">
        <fieldset disabled={pending !== null || saving} className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <label htmlFor="trip-name" className="font-semibold">Trip name</label>
            <input
              id="trip-name"
              className={field}
              value={pending?.draft.name ?? name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Lisbon long weekend"
              aria-invalid={!pending && touched && !!nameError}
              aria-describedby="trip-name-error"
            />
            {!pending && touched && nameError && <p id="trip-name-error" className="text-sm font-medium text-owe">{nameError}</p>}
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="trip-destination" className="font-semibold">Where <span className="font-normal text-muted">(optional)</span></label>
            <input id="trip-destination" className={field} value={pending ? pending.draft.destination ?? "" : destination}
              onChange={(e) => setDestination(e.target.value)} placeholder="Lisbon, Portugal"
              aria-invalid={!pending && touched && !!destinationError}
              aria-describedby={destinationError ? "trip-destination-error" : undefined} />
            {!pending && touched && destinationError && <p id="trip-destination-error" className="text-sm font-medium text-owe">{destinationError}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <label htmlFor="trip-start" className="font-semibold">From</label>
              <input id="trip-start" type="date" className={field} value={pending ? pending.draft.startDate ?? "" : startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="trip-end" className="font-semibold">To</label>
              <input
                id="trip-end"
                type="date"
                className={field}
                value={pending ? pending.draft.endDate ?? "" : endDate}
                min={(pending ? pending.draft.startDate : startDate) || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                aria-invalid={!pending && !!dateError}
                aria-describedby="trip-date-error"
              />
            </div>
          </div>
          {!pending && dateError && <p id="trip-date-error" className="-mt-3 text-sm font-medium text-owe">{dateError}</p>}

          <div className="flex flex-col gap-2">
            <label htmlFor="trip-currency" className="font-semibold">Currency</label>
            <select id="trip-currency" className={field} value={pending?.draft.currency ?? currency} onChange={(e) => setCurrency(e.target.value)}>
              {TRIP_CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <p className="text-sm text-muted">Every cost in the trip uses this currency.</p>
          </div>

        </fieldset>
        {pending && !saving && !askingName && (
          <div className="flex flex-col gap-2 text-sm text-muted" role="status">
            <p>{recoveryNote ?? "This trip may already exist. Retry with the original profile, or check My trips."}</p>
            <Link href="/" className="font-semibold text-brand">Check My trips</Link>
            {confirmingAbandon ? (
              <div className="flex flex-col gap-2">
                <p>Clear this request from this tab? A trip that was already created will still exist.</p>
                <button type="button" className="self-start font-semibold text-owe" onClick={abandonRequest}>
                  Abandon and start a new draft
                </button>
                <button type="button" className="self-start font-semibold text-brand" onClick={() => setConfirmingAbandon(false)}>
                  Keep the request
                </button>
              </div>
            ) : (
              <button type="button" className="self-start font-semibold text-brand" onClick={() => setConfirmingAbandon(true)}>
                Abandon this request
              </button>
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={saving || askingName || confirmingAbandon}
          className="mt-auto h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60"
        >
          {saving ? "Creating…" : pending ? "Retry trip creation" : "Create trip"}
        </button>
      </form>
      {askingName && (
        <NameSheet
          currentName={null}
          cancelLabel="Cancel name entry"
          onClose={() => setAskingName(false)}
          onSaved={() => {
            setProfileSaved(true);
            void submit(input);
          }}
        />
      )}
    </>
  );
}
