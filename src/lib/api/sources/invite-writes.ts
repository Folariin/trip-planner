import type { SupabaseClient } from "@supabase/supabase-js";
import type { Identity } from "../../auth/identity";
import { readSessionClaims } from "../../auth/supabase";
import { checkDisplayName } from "../../displayName";
import type { Database } from "../../supabase/database.types";
import { isInviteCode } from "../invite-code";
import type { Result } from "../types";

type Client = SupabaseClient<Database>;
export interface JoinOptions {
  expectedUser?: string;
  requestId?: string;
  onAttempt?: (userId: string) => void;
  readUserId?: () => Promise<string | null>;
}

export async function joinSupabaseTrip(
  client: Client,
  identity: Pick<Identity, "ensureSignedIn">,
  code: string,
  displayName?: string,
  { expectedUser, requestId, onAttempt, readUserId = async () => (await readSessionClaims(client))?.sub ?? null }: JoinOptions = {},
): Promise<Result<{ tripId: string }>> {
  if (!isInviteCode(code)) {
    return { ok: false, error: { code: "not_found", message: "This invitation link is invalid or has expired." } };
  }
  const checked = displayName === undefined ? null : checkDisplayName(displayName);
  if (checked && !checked.ok) return { ok: false, error: { code: "invalid", message: checked.message } };

  let userId: string;
  if (expectedUser) {
    try {
      if (await readUserId() !== expectedUser) {
        return { ok: false, error: { code: "recovery_session_required", message: "Retry requires the original profile. You may already have joined with it." } };
      }
    } catch {
      return { ok: false, error: { code: "unavailable", message: "We couldn’t check your session. Try again when the connection is back." } };
    }
    userId = expectedUser;
  } else {
    const signedIn = await identity.ensureSignedIn();
    if (!signedIn.ok) return signedIn;
    userId = signedIn.data.user.id;
  }

  onAttempt?.(userId);
  const { data, error, status } = await client.rpc("join_trip", {
    p_invite_code: code,
    p_display_name: checked?.name,
    p_expected_user: userId,
    ...(requestId && { p_request_id: requestId }),
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && data) return { ok: true, data: { tripId: data } };
  if (error?.code === "PT404") {
    return { ok: false, error: { code: "not_found", message: "This invitation link is invalid or has expired." } };
  }
  if (error?.code === "PT412" || error?.code === "23514" || error?.code === "23502") {
    return { ok: false, error: { code: "profile_required", message: "Enter a valid display name to join." } };
  }
  if (error?.code === "PT409") {
    return { ok: false, error: { code: "recovery_session_required", message: "Retry requires the original profile. You may already have joined with it." } };
  }
  if (error?.code === "PT422") return { ok: false, error: { code: "conflict", message: "This invitation attempt already used different details. Check your trips." } };
  if (error?.code === "PT410") {
    return { ok: false, error: { code: "recovery_account_deleted", message: "This profile’s account no longer exists. You can forget this attempt and use another profile." } };
  }
  if (error?.code === "42501" || status === 401 || status === 403) {
    return { ok: false, error: { code: "forbidden", message: "You don’t have permission to join this trip." } };
  }
  if (status === 429) return { ok: false, error: { code: "rate_limited", message: "Too many attempts. Try again in a moment." } };
  throw new Error("Join outcome is unknown");
}
