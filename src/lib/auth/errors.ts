/**
 * How to read Supabase Auth errors. Duck-typed on the error's name, status and code, so this
 * module has no runtime dependency on the Supabase libraries (and unit tests need none).
 *
 * The distinction that matters: "you're signed out" versus "we couldn't check". Treating an
 * outage as signed out would make the next action create a second anonymous account.
 */
import type { ApiError } from "../api/types";

interface AuthErrorLike {
  name?: unknown;
  status?: unknown;
  code?: unknown;
}

const asAuthError = (e: unknown): AuthErrorLike => (e && typeof e === "object" ? (e as AuthErrorLike) : {});

/** The session is gone or no longer valid: the person is signed out. */
export function meansSignedOut(error: unknown): boolean {
  const { name, status } = asAuthError(error);
  if (name === "AuthSessionMissingError" || name === "AuthInvalidJwtError") return true;
  // Auth rejected the token or refresh token (bad_jwt, session_not_found, user_not_found,
  // refresh_token_not_found, refresh_token_already_used, …). Not 429: that's "try later".
  return name === "AuthApiError" && typeof status === "number" && [400, 401, 403, 404].includes(status);
}

/** Auth couldn't be reached or failed on its side: nothing is known about the session. */
export function isTemporary(error: unknown): boolean {
  const { name, status } = asAuthError(error);
  if (name === "AuthRetryableFetchError") return true;
  if (error instanceof TypeError) return true; // fetch itself failed
  return typeof status === "number" && (status === 0 || status === 429 || status >= 500);
}

/** A message a person can act on, for a failed sign-in. Never includes server text. */
export function signInFailure(error: unknown): ApiError {
  const { status, code } = asAuthError(error);
  if (status === 429 || code === "over_request_rate_limit") {
    return { code: "rate_limited", message: "Too many sign-ins from this network. Wait a few minutes and try again." };
  }
  if (code === "anonymous_provider_disabled") {
    return { code: "unavailable", message: "Signing in isn’t available right now. Please try again later." };
  }
  if (isTemporary(error)) {
    return { code: "unavailable", message: "We couldn’t reach the server. Check your connection and try again." };
  }
  return { code: "unauthenticated", message: "We couldn’t sign you in. Please try again." };
}

/** Thrown by server reads when Auth can't say who's signed in. The error page offers a retry. */
export class AuthUnavailableError extends Error {
  constructor() {
    super("Couldn’t check who’s signed in. Please try again.");
    this.name = "AuthUnavailableError";
  }
}
