import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import type { MembershipRequest } from "../../tripMembership";
import type { Result } from "../types";

export async function writeSupabaseMembership(client: SupabaseClient<Database>, request: MembershipRequest): Promise<Result<string>> {
  const { data, error, status } = await client.rpc("write_trip_membership", {
    p_trip_id: request.tripId, p_actor_id: request.actorId, p_request_id: request.requestId,
    p_revision: request.revision, p_target_user: request.targetUser, p_role: request.role,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && data === request.tripId) return { ok: true, data };
  if (error?.code === "PGRST202") return { ok: false, error: { code: "unavailable", message: "Trip membership changes are temporarily unavailable." } };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "This profile cannot make that membership change." } };
  }
  if (error?.code === "PT412") return { ok: false, error: { code: "conflict", message: "Keep at least one active organizer. Promote someone else first." } };
  if (error?.code === "PT409") return { ok: false, error: { code: "conflict", message: "Membership changed. Review the latest People list before trying again." } };
  if (error?.code === "22023") return { ok: false, error: { code: "invalid", message: "Invalid membership change." } };
  throw new Error("Membership write outcome is unknown");
}
