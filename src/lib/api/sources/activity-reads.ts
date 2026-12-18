import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import { activityCursor, compareActivityCursors, type ActivityCursor, type ActivityPage, type TripActivityEvent } from "../../tripActivity";

const FIELDS = "id,actor_id,action,summary,ref_id,created_at,expense_split";
const PAGE_SIZE = 20;
type ActivityRow = Pick<Database["public"]["Tables"]["activity"]["Row"],
  "id" | "actor_id" | "action" | "summary" | "ref_id" | "created_at" | "expense_split">;

function requireRead<T>({ data, error }: { data: T; error: unknown }): NonNullable<T> {
  if (error || data === null || data === undefined) throw new Error("Activity could not be loaded");
  return data;
}

function cursorFor(row: ActivityRow): ActivityCursor {
  const cursor = activityCursor(row.created_at, String(row.id));
  if (!cursor) throw new Error("Activity contains an unreadable cursor");
  return cursor;
}

function mapActivity(row: ActivityRow): TripActivityEvent {
  return {
    id: String(row.id), actorId: row.actor_id, action: row.action, summary: row.summary,
    referenceId: row.ref_id, at: row.created_at, expenseSplit: row.expense_split,
  };
}

/** Every query is bounded. The signed-in cookie client leaves trip membership enforcement to RLS. */
export async function readActivityPage(client: SupabaseClient<Database>, tripId: string, before?: ActivityCursor): Promise<ActivityPage> {
  const rowsBefore = (cursor?: ActivityCursor) => {
    const query = client.from("activity").select(FIELDS).eq("trip_id", tripId)
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    return cursor
      ? query.or(`created_at.lt.${cursor.at},and(created_at.eq.${cursor.at},id.lt.${cursor.id})`)
      : query;
  };
  const [result, head, origin, recorded] = await Promise.all([
    rowsBefore(before).limit(PAGE_SIZE + 1),
    before ? rowsBefore().limit(1) : null,
    client.from("trips").select("created_at,created_by").eq("id", tripId).maybeSingle(),
    client.from("activity").select("id").eq("trip_id", tripId).eq("action", "trip.created").limit(1),
  ]);
  if (origin.error) throw new Error("Activity could not be loaded");
  const rows = requireRead(result).map((row) => ({ cursor: cursorFor(row), event: mapActivity(row) }));
  const hasRecordedOrigin = requireRead(recorded).length > 0;
  const last = rows.at(-1)?.cursor;
  // Probe when a server cap or the end of the timeline may have hidden the lookahead.
  const hasMoreRows = !!last && rows.length <= PAGE_SIZE && requireRead(await rowsBefore(last).limit(1)).length > 0;
  const latestRow = head ? requireRead(head)[0] : undefined;
  let latest = latestRow ? mapActivity(latestRow) : null;

  // Sort persisted trip metadata as a virtual event, after recorded events at an identical timestamp.
  if (origin.data && !hasRecordedOrigin) {
    const cursor = activityCursor(origin.data.created_at, "0");
    if (!cursor) throw new Error("Activity contains an unreadable creation timestamp");
    const event: TripActivityEvent = {
      id: "trip-origin", actorId: origin.data.created_by, action: "trip.created", summary: "",
      referenceId: null, at: cursor.at, expenseSplit: null,
    };
    // If the read was capped, the origin can only appear after the fetched range once it is complete.
    if ((!before || compareActivityCursors(cursor, before) > 0)
        && (!hasMoreRows || (last && compareActivityCursors(cursor, last) < 0))) {
      rows.push({ cursor, event });
      rows.sort((a, b) => compareActivityCursors(a.cursor, b.cursor));
    }
    if (before && (!latestRow || compareActivityCursors(cursor, cursorFor(latestRow)) < 0)) latest = event;
  }

  const more = rows.length > PAGE_SIZE || hasMoreRows;
  const page = rows.slice(0, PAGE_SIZE);
  return {
    asOf: Date.now(), events: page.map(({ event }) => event),
    older: more ? page.at(-1)!.cursor : null, latest,
  };
}
