/**
 * Money helpers. All amounts in the app are integer cents.
 */

/** Parse what a user typed ("45.5", "45.50", "1,200") into cents. Returns null if invalid. */
export function parseToCents(input: string): number | null {
  const cleaned = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** Format cents for display, e.g. formatCents(4550, "USD") → "$45.50". */
export function formatCents(cents: number, currency: string, locale?: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}
