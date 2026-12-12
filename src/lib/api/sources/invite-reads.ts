import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import { isInviteCode } from "../invite-code";
import { isTripId } from "../trip-input";
import type { CurrentUser, InviteMembership, TripPreview } from "../types";

type Client = SupabaseClient<Database>;

function inviteRead<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new Error("The invitation could not be loaded");
  return result.data;
}

/** Only the public projection is read before authentication. */
export async function readTripPreview(client: Client, code: string): Promise<TripPreview | null> {
  if (!isInviteCode(code)) return null;
  const row = inviteRead(await client.rpc("get_trip_preview", { p_invite_code: code }).maybeSingle());
  if (!row) return null;
  return {
    name: row.name,
    destination: row.destination,
    startDate: row.start_date,
    endDate: row.end_date,
    memberNames: row.member_names,
  };
}

export async function readInviteMembership(client: Client, code: string, me: CurrentUser | null): Promise<InviteMembership | null> {
  if (!me || !isInviteCode(code)) return null;
  const membership = inviteRead(await client.rpc("get_invite_membership", { p_invite_code: code }).maybeSingle());
  return membership ? { tripId: membership.trip_id, status: membership.status } : null;
}

/** Load the code only for the People page of an active member, under trip RLS. */
export async function readInviteCode(client: Client, tripId: string, me: CurrentUser | null): Promise<string | null> {
  if (!me || !isTripId(tripId)) return null;
  return inviteRead(await client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
}
