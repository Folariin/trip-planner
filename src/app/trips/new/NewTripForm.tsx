"use client";

import { useRef, useState } from "react";
import { NameSheet } from "@/components/NameSheet";
import { useMutation } from "@/components/useMutation";
import { createTrip, isDemoMode, type NewTrip } from "@/lib/api";
import { isTripId, TRIP_CURRENCIES, validateTrip } from "@/lib/api/trip-input";
import { onSuccess } from "@/lib/api/effects";

const field = "h-12 w-full rounded-2xl border-2 border-line bg-surface px-4 text-base outline-none focus:border-brand";

const DRAFT_REQUEST = "trip-planner:create-trip";

function draftRequestId(draft: NewTrip): string {
  const payload = JSON.stringify(draft);
  const freshId = crypto.randomUUID();
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_REQUEST) ?? "null");
    if (saved?.payload === payload && typeof saved.id === "string" && isTripId(saved.id)) return saved.id;
    sessionStorage.setItem(DRAFT_REQUEST, JSON.stringify({ payload, id: freshId }));
  } catch {
    // The form keeps the same ID in memory if session storage is disabled.
  }
  return freshId;
}

export function NewTripForm({ hasProfile, defaultCurrency }: { hasProfile: boolean; defaultCurrency: string }) {
  const { run, busy: saving } = useMutation();
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [touched, setTouched] = useState(false);
  const [askingName, setAskingName] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const request = useRef<{ id: string; draft: NewTrip } | null>(null);
  const { input, nameError, dateError, currencyError } = validateTrip({ name, destination, startDate, endDate, currency });

  async function submit(draft: NewTrip) {
    const active = request.current ??= { id: draftRequestId(draft), draft };
    setSubmitted(true);
    await run(async () => {
      const result = await createTrip(active.draft, active.id);
      if (!result.ok) {
        request.current = null;
        setSubmitted(false);
        if (result.error.code === "profile_required") setAskingName(true);
        return result;
      }
      try {
        sessionStorage.removeItem(DRAFT_REQUEST);
      } catch {
        // The successful result is enough to navigate.
      }
      return result;
    }, onSuccess.createTrip);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || askingName) return;
    setTouched(true);
    if (nameError || dateError || currencyError) return;
    if (isDemoMode()) {
      void run(() => createTrip(input, ""), onSuccess.createTrip);
    } else if (!hasProfile && !profileSaved && !request.current) {
      setAskingName(true);
    } else {
      void submit(input);
    }
  }

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="flex flex-1 flex-col gap-5">
        <fieldset disabled={submitted} className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <label htmlFor="trip-name" className="font-semibold">Trip name</label>
            <input
              id="trip-name"
              className={field}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Lisbon long weekend"
              aria-invalid={touched && !!nameError}
              aria-describedby="trip-name-error"
            />
            {touched && nameError && <p id="trip-name-error" className="text-sm font-medium text-owe">{nameError}</p>}
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="trip-destination" className="font-semibold">Where <span className="font-normal text-muted">(optional)</span></label>
            <input id="trip-destination" className={field} value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Lisbon, Portugal" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <label htmlFor="trip-start" className="font-semibold">From</label>
              <input id="trip-start" type="date" className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="trip-end" className="font-semibold">To</label>
              <input
                id="trip-end"
                type="date"
                className={field}
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                aria-invalid={!!dateError}
                aria-describedby="trip-date-error"
              />
            </div>
          </div>
          {dateError && <p id="trip-date-error" className="-mt-3 text-sm font-medium text-owe">{dateError}</p>}

          <div className="flex flex-col gap-2">
            <label htmlFor="trip-currency" className="font-semibold">Currency</label>
            <select id="trip-currency" className={field} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {TRIP_CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <p className="text-sm text-muted">Every cost in the trip uses this currency.</p>
          </div>

        </fieldset>
        <button
          type="submit"
          disabled={saving || askingName}
          className="mt-auto h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60"
        >
          {saving ? "Creating…" : submitted ? "Retry trip creation" : "Create trip"}
        </button>
      </form>
      {askingName && (
        <NameSheet
          currentName={null}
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
