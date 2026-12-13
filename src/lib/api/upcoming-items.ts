import type { Item } from "./types";

type Schedule = Pick<Item, "id" | "title" | "status" | "day" | "startTime">;

export function viewerCalendarDate(now = new Date(), timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") => parts.find((entry) => entry.type === type)!.value;
  return part("year").padStart(4, "0") + "-" + part("month") + "-" + part("day");
}

export function upcomingItems(items: Schedule[], today: string) {
  return items.filter((item): item is Schedule & { day: string } => item.day !== null && item.day >= today)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.startTime ?? "24:00").localeCompare(b.startTime ?? "24:00") || a.id.localeCompare(b.id))
    .slice(0, 3);
}
