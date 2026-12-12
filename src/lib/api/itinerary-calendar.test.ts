import { expect, it } from "vitest";
import { CALENDAR_PAGE_DAYS } from "../format";
import { itineraryCalendar } from "./itinerary-calendar";

it("pages through every day of a long trip, including empty days beyond the first 60", () => {
  const first = itineraryCalendar("2028-01-01", "2028-05-06", [], null);
  expect(first.days).toHaveLength(CALENDAR_PAGE_DAYS);
  expect(first.days.at(-1)).toBe("2028-02-29");
  const second = itineraryCalendar("2028-01-01", "2028-05-06", [], first.next);
  expect(second.days[0]).toBe("2028-03-01");
  expect(second.previous).toBe("2028-01-01");
  const last = itineraryCalendar("2028-01-01", "2028-05-06", [], "2028-05-06");
  expect(last.days.at(-1)).toBe("2028-05-06");
  expect(last.next).toBeNull();
});

it("bounds the visible strip even with dates far outside the trip", () => {
  const page = itineraryCalendar("2028-01-01", "2028-01-03", ["2050-01-01"], "2050-01-01");
  expect(page.days).toContain("2050-01-01");
  expect(page.days.length).toBeLessThanOrEqual(CALENDAR_PAGE_DAYS);
});
