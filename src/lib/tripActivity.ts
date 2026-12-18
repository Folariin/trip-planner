import type { IconName } from "@/components/ui/Icon";
import type { Json } from "./supabase/database.types";

export type ActivityCursor = { at: string; id: number };
export interface TripActivityEvent {
  id: string;
  actorId: string | null;
  action: string;
  summary: string;
  referenceId: string | null;
  at: string;
  expenseSplit: Json | null;
}
export interface ActivityPage {
  asOf: number;
  events: TripActivityEvent[];
  older: ActivityCursor | null;
  /** Live head shown separately while reading an older page. */
  latest: TripActivityEvent | null;
}

/** Keep Postgres fractional seconds intact. Key zero represents synthetic trip creation. */
export function activityCursor(at: unknown, id: unknown): ActivityCursor | null {
  if (typeof at !== "string" || typeof id !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(id)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)
      || !Number.isFinite(Date.parse(at))) return null;
  const key = Number(id);
  return Number.isSafeInteger(key) ? { at, id: key } : null;
}

/** Match the database order, including ties within a millisecond and equivalent time zones. */
export function compareActivityCursors(a: ActivityCursor, b: ActivityCursor): number {
  const submillisecond = (at: string) => (at.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3);
  return Date.parse(b.at) - Date.parse(a.at)
    || Number(submillisecond(b.at)) - Number(submillisecond(a.at))
    || b.id - a.id;
}

type Description = { icon: IconName; title: string; detail?: string; state?: string };
const fallback = (event: TripActivityEvent): Description => ({
  icon: "info", title: "Trip activity", detail: event.summary || undefined,
});

export function describeActivity(event: TripActivityEvent, names: ReadonlyMap<string, string>): Description {
  const title = event.summary || undefined;
  const subject = event.referenceId ? (names.get(event.referenceId) ?? "a member") : "a member";
  switch (event.action) {
    case "invite.rotated": return { icon: "link", title: "Reset the invite link" };
    case "trip.updated": return { icon: "activity", title: "Edited trip details", detail: title };
    case "trip.created": return { icon: "plus", title: "Created the trip" };
    case "member.joined": return { icon: "link", title: "Joined the trip" };
    case "member.left": return { icon: "close", title: "Left the trip" };
    case "member.rejoined": return { icon: "link", title: "Rejoined the trip" };
    case "member.role_changed":
      if (title === "Role changed to organizer") return { icon: "check", title: `Made ${subject} an organizer` };
      if (title === "Role changed to member") return { icon: "info", title: `Changed ${subject}’s role to member` };
      return { icon: "info", title: "Changed a member’s role", detail: title };
    case "item.created": return { icon: "plus", title: "Added an itinerary item", detail: title };
    case "item.updated": return { icon: "activity", title: "Edited an itinerary item", detail: title };
    case "item.deleted": return { icon: "delete", title: "Deleted an itinerary item", detail: title };
    case "item.status_changed": {
      const match = title?.match(/^(.*) marked (booked|planned|proposed)$/s);
      return match ? { icon: "check", title: `Marked an itinerary item ${match[2]}`, detail: match[1] }
        : { icon: "activity", title: "Changed an itinerary status", detail: title };
    }
    case "item.participation_changed": return { icon: "activity", title: "Changed activity participation", detail: title };
    case "expense.created": return { icon: "other", title: "Recorded an expense", detail: title };
    case "expense.updated": return { icon: "other", title: "Edited an expense", detail: title };
    case "expense.deleted": return { icon: "delete", title: "Deleted an expense", detail: title };
    case "expense.enrolled": return { icon: "plus", title: "Joined an expense", detail: title };
    case "expense.joined": return { icon: "plus", title: "Joined an expense", detail: title };
    case "expense.unenrolled": {
      const memberId = shareChange(event.expenseSplit)?.member;
      return { icon: "close", title: `Removed ${(memberId && names.get(memberId)) || "a participant"} from an expense`, detail: title };
    }
    case "expense.member_removed": return { icon: "close", title: "Removed a participant from an expense", detail: title };
    case "expense.participant_left": return { icon: "info", title: "Left the trip with a recorded expense share", detail: title };
    case "settlement.recorded": return { icon: "other", title: "Recorded an external payment", state: "Pending when recorded",
      detail: title?.startsWith("Payment of ") ? title : undefined };
    case "settlement.confirmed": return { icon: "check", title: "Confirmed payment receipt", state: "Confirmed",
      detail: title?.startsWith("Payment of ") ? title : undefined };
    case "settlement.cancelled": return { icon: "close", title: "Cancelled a payment record", state: "Cancelled" };
    default: return fallback(event);
  }
}

type JsonObject = { [key: string]: Json | undefined };
const isObject = (input: Json | undefined): input is JsonObject => !!input && typeof input === "object" && !Array.isArray(input);
function recordedShares(input: Json | undefined) {
  if (!isObject(input)) return null;
  const entries = Object.entries(input);
  if (entries.some(([, cents]) => typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 0)) return null;
  return new Map(entries as [string, number][]);
}
export function shareChange(input: Json | null) {
  if (!isObject(input)) return null;
  const { payer, member } = input;
  const before = recordedShares(input.before);
  if (typeof payer !== "string" || typeof member !== "string" || !before) return null;
  return { payer, member, before, after: recordedShares(input.after) };
}

export function activityTime(at: string, now: number) {
  const date = new Date(at);
  const seconds = Math.floor(Math.max(0, now - date.getTime()) / 1000);
  const relative = new Intl.RelativeTimeFormat("en", { numeric: "always" });
  const absolute = new Intl.DateTimeFormat("en", {
    dateStyle: "medium", timeStyle: "long", timeZone: "UTC",
  }).format(date);
  const label = seconds < 60 ? "Just now"
    : seconds < 3600 ? relative.format(-Math.floor(seconds / 60), "minute")
    : seconds < 86400 ? relative.format(-Math.floor(seconds / 3600), "hour")
    : seconds < 30 * 86400 ? relative.format(-Math.floor(seconds / 86400), "day")
    : seconds < 365 * 86400 ? relative.format(-Math.min(11, Math.floor(seconds / (30 * 86400))), "month")
    : relative.format(-Math.floor(seconds / (365 * 86400)), "year");
  return { label, absolute };
}
