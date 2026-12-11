import { describe, expect, it } from "vitest";
import { dayParts, daysBetween, daysUntil, formatDateRange, formatMoney, formatTime, tripTiming } from "./format";

describe("format", () => {
  it("formats date ranges", () => {
    expect(formatDateRange("2027-06-12", "2027-06-15")).toBe("Jun 12–15");
    expect(formatDateRange("2027-06-30", "2027-07-02")).toBe("Jun 30–Jul 2");
    expect(formatDateRange("2026-12-30", "2027-01-02")).toBe("Dec 30, 2026–Jan 2, 2027");
    expect(formatDateRange(null, null)).toBe("Dates to be decided");
  });

  it("lists days and day parts", () => {
    expect(daysBetween("2027-06-12", "2027-06-15")).toEqual(["2027-06-12", "2027-06-13", "2027-06-14", "2027-06-15"]);
    expect(dayParts("2027-06-12")).toEqual({ dow: "Sat", num: "12" });
  });

  it("formats times and money", () => {
    expect(formatTime("14:30")).toBe("2:30 PM");
    expect(formatTime("00:05")).toBe("12:05 AM");
    expect(formatMoney(137000, "USD")).toBe("$1,370");
    expect(formatMoney(1250, "USD")).toBe("$12.50");
  });

  it("counts days until a date", () => {
    expect(daysUntil("2027-06-12", new Date("2026-12-10T23:00:00Z"))).toBe(184);
  });

  it("works out where a trip is in time", () => {
    const today = new Date("2027-06-13T12:00:00Z");
    expect(tripTiming(null, null, today)).toEqual({ kind: "undated" });
    expect(tripTiming(null, "2027-06-20", today)).toEqual({ kind: "undated" });
    expect(tripTiming("2027-06-20", "2027-06-22", today)).toEqual({ kind: "upcoming", days: 7 });
    expect(tripTiming("2027-06-13", "2027-06-15", today)).toEqual({ kind: "today" });
    expect(tripTiming("2027-06-12", "2027-06-15", today)).toEqual({ kind: "ongoing" });
    expect(tripTiming("2027-06-12", null, today)).toEqual({ kind: "past" });
    expect(tripTiming("2027-06-01", "2027-06-05", today)).toEqual({ kind: "past" });
  });
});
