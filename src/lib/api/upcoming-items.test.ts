import { expect, it } from "vitest";
import { upcomingItems, viewerCalendarDate } from "./upcoming-items";

it("uses the viewer calendar day at a UTC boundary", () => {
  const now = new Date("2026-12-12T02:00:00Z");
  expect(viewerCalendarDate(now, "America/Los_Angeles")).toBe("2026-12-11");
  expect(viewerCalendarDate(now, "Pacific/Kiritimati")).toBe("2026-12-12");
});

it("includes today, sorts by time and caps the list at three", () => {
  const item = (id: string, day: string | null, startTime: string | null = null) =>
    ({ id, day, startTime, title: id, status: "planned" as const });
  const items = [
    item("next", "2026-12-12"), item("untimed", "2026-12-11"), item("late", "2026-12-11", "20:00"),
    item("past", "2026-12-10"), item("undated", null), item("early", "2026-12-11", "07:00"),
  ];
  expect(upcomingItems(items, "2026-12-11").map(({ id }) => id)).toEqual(["early", "late", "untimed"]);
});
