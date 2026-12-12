import { CALENDAR_PAGE_DAYS, daysBetween } from "../format";

const DAY_MS = 86_400_000;
const time = (day: string) => Date.parse(day + "T00:00:00Z");
const iso = (millis: number) => new Date(millis).toISOString().slice(0, 10);

/** Page through the trip and populated dates without rendering the whole date range. */
export function itineraryCalendar(
  start: string | null, end: string | null, scheduled: readonly (string | null)[], selected: string | null,
): { days: string[]; first: string | null; last: string | null; previous: string | null; next: string | null } {
  let first = start ?? end;
  let last = end ?? start;
  for (const day of scheduled) {
    if (!day) continue;
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;
  }
  if (!first || !last) return { days: [], first, last, previous: null, next: null };
  const anchor = selected && selected >= first && selected <= last && Number.isFinite(time(selected)) ? selected : first;
  const offset = Math.floor((time(anchor) - time(first)) / (CALENDAR_PAGE_DAYS * DAY_MS)) * CALENDAR_PAGE_DAYS;
  const pageStart = time(first) + offset * DAY_MS;
  const next = pageStart + CALENDAR_PAGE_DAYS * DAY_MS;
  return {
    days: daysBetween(iso(pageStart), last),
    first, last,
    previous: offset > 0 ? iso(pageStart - CALENDAR_PAGE_DAYS * DAY_MS) : null,
    next: next <= time(last) ? iso(next) : null,
  };
}
