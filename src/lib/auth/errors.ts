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

/**
 * Auth error codes that mean the stored session is definitely over: Auth no longer recognises it,
 * its refresh token, or its user. Matched on Auth's explicit error code, never on HTTP status:
 * a 400 or 403 for another reason (a bad request, a ban, a hook failing) is not "signed out".
 */
export const SESSION_INVALID_CODES: ReadonlySet<string> = new Set([
  "session_not_found",
  "session_expired",
  "refresh_token_not_found",
  "refresh_token_already_used",
  "user_not_found",
  "bad_jwt",
  // Auth's refresh endpoint answers a malformed refresh token with validation_failed ("Refresh
  // token is not valid", supabase/auth internal/api/token_refresh.go). That code is broad
  // elsewhere, but here it can only be about the stored token: the session calls this module
  // classifies (getSession, getClaims) send Auth nothing else to validate. Such a token can never
  // be refreshed; failing closed on it would leave the person on the error page on every visit.
  "validation_failed",
]);

/**
 * The stored session is definitely invalid: the library found none to use (AuthSessionMissingError),
 * the token failed verification (AuthInvalidJwtError), or Auth refused it with one of the codes
 * above. Anything else, including errors this code doesn't recognise, means "couldn't tell".
 */
export function sessionIsInvalid(error: unknown): boolean {
  const { name, code } = asAuthError(error);
  if (name === "AuthSessionMissingError" || name === "AuthInvalidJwtError") return true;
  return name === "AuthApiError" && typeof code === "string" && SESSION_INVALID_CODES.has(code);
}

/** Auth couldn't be reached or failed on its side: nothing is known about the session. */
export function isTemporary(error: unknown): boolean {
  const { name, status } = asAuthError(error);
  if (name === "AuthRetryableFetchError") return true;
  if (error instanceof TypeError) return true; // fetch itself failed
  return typeof status === "number" && (status === 0 || status === 429 || status >= 500);
}

/** A message for when the existing session couldn't be checked, so no new account was made. */
export function sessionCheckFailure(error: unknown): ApiError {
  const { status, code } = asAuthError(error);
  if (status === 429 || code === "over_request_rate_limit") {
    return { code: "rate_limited", message: "Too many attempts from this network. Wait a few minutes and try again." };
  }
  return { code: "unavailable", message: "We couldn’t check whether you’re already signed in. Please try again." };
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
