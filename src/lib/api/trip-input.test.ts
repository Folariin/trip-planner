import { readFileSync } from "node:fs";
import { NAME_TRIM_CHARS } from "../displayName";
import { describe, expect, it } from "vitest";
import { defaultTripCurrency, TRIP_CURRENCIES, TRIP_DESTINATION_MAX, validateTrip } from "./trip-input";

describe("trip input", () => {
  const base = { name: "Porto", currency: "EUR" };
  it("trims the trip name and optional destination and counts Unicode code points", () => {
    const name = "🚆".repeat(100);
    expect(validateTrip({ ...base, name: " \u200B" + name + "\u2060 ", destination: " Porto " }))
      .toMatchObject({ input: { name, destination: "Porto" }, nameError: null });
    expect(validateTrip({ ...base, name: name + "a" }).nameError).toBeTruthy();
    expect(validateTrip({ ...base, name: "\u200B\t\u2060" }).nameError).toBeTruthy();
  });

  it("accepts optional dates and rejects impossible or reversed dates", () => {
    expect(validateTrip(base).dateError).toBeNull();
    expect(validateTrip({ ...base, endDate: "2028-02-29" }).dateError).toBeNull();
    expect(validateTrip({ ...base, endDate: "2027-02-29" }).dateError).toBeTruthy();
    expect(validateTrip({ ...base, startDate: "2028-05-10", endDate: "2028-05-09" }).dateError).toBeTruthy();
    expect(validateTrip({ ...base, startDate: "0000-01-01" }).dateError).toBeTruthy();
  });

  it("defaults from locale preferences while accepting any supported selection", () => {
    expect(defaultTripCurrency(["en-CA"])).toBe("CAD");
    expect(defaultTripCurrency(["de-DE"])).toBe("EUR");
    expect(defaultTripCurrency(["bad_tag", "ja-JP", "en-GB"])).toBe("GBP");
    expect(defaultTripCurrency(["ja-JP"])).toBe("USD");
    expect(validateTrip({ ...base, currency: "CAD" }).currencyError).toBeNull();
    expect(validateTrip({ ...base, currency: "JPY" }).currencyError).toBeTruthy();
  });
});

it("normalizes destination like a trip name and counts Unicode code points", () => {
  const destination = "🚆".repeat(TRIP_DESTINATION_MAX);
  const draft = { name: "Porto", currency: "EUR" };
  expect(validateTrip({ ...draft, destination: "\u200b\t" + destination + "\u2060" }))
    .toMatchObject({ input: { destination }, destinationError: null });
  expect(validateTrip({ ...draft, destination: "\u200b\u2060" }).input.destination).toBeUndefined();
  expect(validateTrip({ ...draft, destination: destination + "a" }).destinationError).toBeTruthy();
});

it("keeps the SQL validation and audit aligned with frontend whitespace, currencies and destination length", () => {
  const files = [
    ".github/scripts/trip-constraint-status.sql",
    "supabase/migrations/20261212030000_create_trip.sql",
  ];
  for (const file of files) {
    const sql = readFileSync(file, "utf8");
    const trimSets = [...sql.matchAll(/E'((?:\\u[0-9A-F]{4})+)'/gi)];
    expect(trimSets.length, file).toBeGreaterThan(1);
    for (const [, escaped] of trimSets) {
      const decoded = escaped.replace(/\\u([0-9A-F]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      expect(decoded, file).toBe(NAME_TRIM_CHARS);
    }
    const currencies = [...sql.matchAll(/\b(?:p_)?currency (?:not )?in \(([^)]+)\)/gi)];
    expect(currencies.length, file).toBeGreaterThan(0);
    for (const [, list] of currencies) {
      expect([...list.matchAll(/'([A-Z]{3})'/g)].map((match) => match[1]), file).toEqual(TRIP_CURRENCIES);
    }
    expect(sql.match(/char_length\(destination\) (?:not )?between 1 and (\d+)/)?.[1], file)
      .toBe(String(TRIP_DESTINATION_MAX));
  }
});
