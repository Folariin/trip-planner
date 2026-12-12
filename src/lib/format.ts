/** Date and money formatting. Dates are YYYY-MM-DD strings read as calendar days (no time zone shifts). */
import { formatCents } from "./money";

export { formatCents };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(day(iso));

/** "Jun 12–15", "Jun 30–Jul 2", "Dec 30, 2026–Jan 2, 2027" */
export function formatDateRange(start: string | null, end: string | null): string {
  if (!start) return "Dates to be decided";
  if (!end || end === start) return fmt(start, { month: "short", day: "numeric" });
  const [sy, sm] = start.split("-");
  const [ey, em] = end.split("-");
  if (sy !== ey) return `${fmt(start, { month: "short", day: "numeric", year: "numeric" })}–${fmt(end, { month: "short", day: "numeric", year: "numeric" })}`;
  if (sm !== em) return `${fmt(start, { month: "short", day: "numeric" })}–${fmt(end, { month: "short", day: "numeric" })}`;
  return `${fmt(start, { month: "short", day: "numeric" })}–${Number(end.split("-")[2])}`;
}

/** "Fri, Jun 12" */
export function formatDay(iso: string): string {
  return fmt(iso, { weekday: "short", month: "short", day: "numeric" });
}

/** { dow: "Fri", num: "12" } for day pickers */
export function dayParts(iso: string): { dow: string; num: string } {
  return { dow: fmt(iso, { weekday: "short" }), num: String(Number(iso.split("-")[2])) };
}

export const CALENDAR_PAGE_DAYS = 60;

/** Up to one calendar page from start to end, inclusive. */
export function daysBetween(start: string | null, end: string | null): string[] {
  if (!start) return [];
  const out: string[] = [];
  const last = day(end ?? start).getTime();
  for (let t = day(start).getTime(); t <= last && out.length < CALENDAR_PAGE_DAYS; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** "2:30 PM" from "14:30" */
export function formatTime(hhmm: string | null): string {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Whole days from today until a date (negative if it's past). */
export function daysUntil(iso: string, today = new Date()): number {
  const t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((day(iso).getTime() - t) / 86_400_000);
}

export type TripTiming =
  | { kind: "undated" }
  | { kind: "upcoming"; days: number }
  | { kind: "today" }
  | { kind: "ongoing" }
  | { kind: "past" };

/** Where a trip is in time, for countdowns and sorting. A trip with no start date is "undated", never "ongoing". */
export function tripTiming(start: string | null, end: string | null, today = new Date()): TripTiming {
  if (!start) return { kind: "undated" };
  const days = daysUntil(start, today);
  if (days > 0) return { kind: "upcoming", days };
  if (days === 0) return { kind: "today" };
  return daysUntil(end ?? start, today) >= 0 ? { kind: "ongoing" } : { kind: "past" };
}

/** "$1,370" for whole dollars, "$12.50" otherwise. */
export function formatMoney(cents: number, currency: string): string {
  const abs = Math.abs(cents);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: abs % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
