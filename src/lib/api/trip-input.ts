import { trimName } from "../displayName";
import type { NewTrip } from "./types";

export const TRIP_DESTINATION_MAX = 120;
export const TRIP_CURRENCIES = ["USD", "CAD", "EUR", "GBP", "AUD", "MXN", "NGN"] as const;
const euroRegions = "AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK".split(" ");
const currenciesByRegion: Partial<Record<string, string>> = {
  US: "USD", CA: "CAD", GB: "GBP", AU: "AUD", MX: "MXN", NG: "NGN",
};

export function defaultTripCurrency(locales: readonly string[]): string {
  for (const locale of locales) {
    try {
      const region = new Intl.Locale(locale).maximize().region;
      if (region && euroRegions.includes(region)) return "EUR";
      if (region && currenciesByRegion[region]) return currenciesByRegion[region];
    } catch {
      // Ignore a malformed locale preference.
    }
  }
  return "USD";
}

export const isTripId = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value + "T");
}

export function validateTrip(input: NewTrip) {
  const name = trimName(input.name);
  const destination = trimName(input.destination ?? "") || undefined;
  const startDate = input.startDate || undefined;
  const endDate = input.endDate || undefined;
  const nameError = !name ? "Give the trip a name"
    : [...name].length > 100 ? "Use 100 characters or fewer" : null;
  const dateError = (startDate && !validDate(startDate)) || (endDate && !validDate(endDate))
    ? "Enter valid dates"
    : startDate && endDate && endDate < startDate ? "The trip can’t end before it starts" : null;
  const destinationError = destination && [...destination].length > TRIP_DESTINATION_MAX
    ? `Use ${TRIP_DESTINATION_MAX} characters or fewer for the destination` : null;
  const currencyError = TRIP_CURRENCIES.some((currency) => currency === input.currency)
    ? null : "Choose a supported currency";
  return {
    input: { name, destination, startDate, endDate, currency: input.currency },
    nameError, dateError, destinationError, currencyError,
  };
}
