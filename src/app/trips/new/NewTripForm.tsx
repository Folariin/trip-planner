"use client";

import { useState } from "react";
import { useMutation } from "@/components/useMutation";
import { createTrip } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";

const field = "h-12 w-full rounded-2xl border-2 border-line bg-surface px-4 text-base outline-none focus:border-brand";

export function NewTripForm() {
  const { run, busy: saving } = useMutation();
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currency, setCurrency] = useState("USD");

  const nameError = name.trim().length === 0 ? "Give the trip a name" : name.length > 100 ? "Keep it under 100 characters" : null;
  const dateError = startDate && endDate && endDate < startDate ? "The trip can’t end before it starts" : null;
  const [touched, setTouched] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (nameError || dateError) return;
    await run(
      () =>
        createTrip({
          name: name.trim(),
          destination: destination.trim() || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          currency,
        }),
      onSuccess.createTrip,
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-1 flex-col gap-5">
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
          {["USD", "CAD", "EUR", "GBP", "AUD", "MXN", "NGN"].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <p className="text-sm text-muted">Every cost in the trip uses this currency.</p>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="mt-auto h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60"
      >
        {saving ? "Creating…" : "Create trip"}
      </button>
    </form>
  );
}
