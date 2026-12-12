import { expect, it } from "vitest";
import { checkItem, safeItemUrl } from "./item-input";

it("rejects unsafe schemes, credentials, whitespace and backslashes in itinerary links", () => {
  for (const value of ["javascript:alert(1)", "data:text/plain,hello", "//example.com", "https://trusted.example@other.example",
    "https://example.com\\unsafe", "https://example.com/raw space"]) expect(safeItemUrl(value)).toBeNull();
  for (const value of ["https://example..com", "https://example.com:65536", "https://-bad.example",
    "https://example.com/%xy", "https://127.0.0.1", "https://example.com/\u200b"]) expect(safeItemUrl(value)).toBeNull();
  const accepted = "https://example.com:65535/path%20here?x=1#anchor";
  expect(safeItemUrl(accepted)).toBe(accepted);
});

it("validates optional dates, times and integer-cent estimates without treating zero as missing", () => {
  const item = { title: " Lunch ", type: "food", status: "proposed", day: "2028-02-29", startTime: "13:05", estimatedCents: 0 } as const;
  expect(checkItem(item)).toBeNull();
  expect(checkItem({ ...item, title: "🍜".repeat(200) })).toBeNull();
  for (const patch of [{ day: "2027-02-29" }, { startTime: "24:00" }, { estimatedCents: 2.5 }, { estimatedCents: -1 }, { title: "\u00a0\u200b\u2060" }, { title: "🍜".repeat(201) }]) {
    expect(checkItem({ ...item, ...patch })).toBeTruthy();
  }
});
