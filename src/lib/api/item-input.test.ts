import { expect, it } from "vitest";
import { checkItem, safeItemUrl } from "./item-input";

it("rejects unsafe schemes, credentials, whitespace and backslashes in itinerary links", () => {
  for (const value of ["javascript:alert(1)", "data:text/plain,hello", "//example.com", "https://trusted.example@other.example",
    "https://example.com\\unsafe", "https://example.com/raw space"]) expect(safeItemUrl(value)).toBeNull();
  expect(safeItemUrl("https://example.com/path?x=1#anchor")).toBe("https://example.com/path?x=1#anchor");
});

it("validates optional dates, times and integer-cent estimates without treating zero as missing", () => {
  const item = { title: " Lunch ", type: "food", status: "proposed", day: "2028-02-29", startTime: "13:05", estimatedCents: 0 } as const;
  expect(checkItem(item)).toBeNull();
  for (const patch of [{ day: "2027-02-29" }, { startTime: "24:00" }, { estimatedCents: 2.5 }, { estimatedCents: -1 }, { title: "  " }]) {
    expect(checkItem({ ...item, ...patch })).toBeTruthy();
  }
});
