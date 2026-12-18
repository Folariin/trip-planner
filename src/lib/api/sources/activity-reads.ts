import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import { activityCursor, type ActivityCursor, type ActivityPage, type TripActivityEvent } from "../../tripActivity";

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
  const [result, head] = await Promise.all([
    rowsBefore(before).limit(PAGE_SIZE + 1),
    before ? rowsBefore().limit(1) : null,
  ]);
  const fetched = requireRead(result);
  const rows = fetched.slice(0, PAGE_SIZE);
  const last = rows.length ? cursorFor(rows[rows.length - 1]) : null;
  // Probe after the last returned row when the API cap hides the lookahead.
  const more = fetched.length > PAGE_SIZE || (!!last && requireRead(await rowsBefore(last).limit(1)).length > 0);
  const events = rows.map(mapActivity);
  const latest = head ? requireRead(head)[0] : undefined;

  if (!more) {
    // Creation was persisted in trips before the app had a feed producer.
    // Use only that historical timestamp and actor, without assuming the original title.
    const [origin, recorded] = await Promise.all([
      client.from("trips").select("created_at,created_by").eq("id", tripId).maybeSingle(),
      client.from("activity").select("id").eq("trip_id", tripId).eq("action", "trip.created").limit(1),
    ]);
    if (origin.error) throw new Error("Activity could not be loaded");
    if (origin.data && !requireRead(recorded).length && (!before || Date.parse(origin.data.created_at) <= Date.parse(before.at))) {
      const created: TripActivityEvent = {
        id: "trip-origin", actorId: origin.data.created_by, action: "trip.created", summary: "",
        referenceId: null, at: origin.data.created_at, expenseSplit: null,
      };
      events.push(created);
    }
  }
  return { asOf: Date.now(), events, older: more ? last : null, latest: latest ? mapActivity(latest) : null };
}
