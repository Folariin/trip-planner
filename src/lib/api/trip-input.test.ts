import { describe, expect, it } from "vitest";
import { defaultTripCurrency, validateTrip } from "./trip-input";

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
