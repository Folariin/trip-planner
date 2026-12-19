/**
 * The app's data contract. Every screen talks to data through these types and
 * the functions in ./index.ts, never to Supabase directly. Field names follow
 * the database (snake_case columns become camelCase here).
 */
import type { MemberId } from "../balances";
import type { BudgetExpense, ItemStatus } from "../budget";

export type { MemberId, ItemStatus };

export type MemberRole = "organizer" | "member";
export type MemberStatus = "active" | "left";
export type ItemType = "stay" | "activity" | "transport" | "food" | "other";
export type SplitType = "equal" | "custom";

export interface CurrentUser {
  id: MemberId;
  displayName: string;
  /** False until they link an email (US-06). */
  hasEmail: boolean;
}

export interface Member {
  id: MemberId;
  displayName: string;
  role: MemberRole;
  status: MemberStatus;
  /** ISO timestamp */
  joinedAt: string;
  revision?: number;
}

export interface Trip {
  id: string;
  name: string;
  destination: string | null;
  /** YYYY-MM-DD */
  startDate: string | null;
  /** YYYY-MM-DD */
  endDate: string | null;
  /** ISO 4217, e.g. "USD" */
  currency: string;
  revision?: number;
  inviteCode?: string;
  members: Member[];
}

export interface FormerTrip {
  id: string;
  name: string;
  currency: string;
  departedAt: string | null;
  membershipRevision: number;
  netCents: number;
  paidCents: number;
  shareCents: number;
  costs: { id: string; title: string; payerName: string; paidCents: number | null; shareCents: number | null }[];
  changes: {
    id: number; createdAt: string; title: string; payerName: string;
    removed: boolean; paidCents: number | null; shareCents: number | null;
  }[];
  offer: { to: string; name: string; amountCents: number } | null;
}

export interface TripSummary {
  id: string;
  name: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  memberCount: number;
  /** My net balance in cents: positive = I'm owed, negative = I owe. */
  myNetCents: number;
  myStatus: MemberStatus;
}

export interface InviteMembership {
  tripId: string;
  status: MemberStatus;
}

export interface TripPreview {
  /** Sample trip ID for the demo catch-up link only. */
  demoTripId?: string;
  name: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  memberNames: string[];
}

export interface Item {
  id: string;
  tripId: string;
  type: ItemType;
  status: ItemStatus;
  title: string;
  /** YYYY-MM-DD, or null for unscheduled */
  day: string | null;
  /** HH:MM, 24-hour */
  startTime: string | null;
  location: string | null;
  url: string | null;
  notes: string | null;
  /** Expected total cost. 0 = free; null = nobody has estimated it yet. */
  estimatedCents: number | null;
  /** Selected members. The Everyone mode covers all active members. */
  participantIds: MemberId[];
  everyoneParticipates?: boolean;
  createdBy: MemberId;
  /** Current write revision. Demo items are read-only. */
  revision?: number;
}

export interface TripExpense extends BudgetExpense {
  tripId: string;
  title: string;
  splitType: SplitType;
  createdBy: MemberId;
  /** ISO timestamp */
  createdAt: string;
  revision?: number;
}

export interface TripSettlement {
  id: string;
  tripId: string;
  from: MemberId;
  to: MemberId;
  amountCents: number;
  /** ISO timestamp, or null while waiting for the receiver to confirm */
  confirmedAt: string | null;
  cancelledAt?: string | null;
  createdAt?: string;
}

// ---------------------------------------------------------------- inputs

export interface NewTrip {
  name: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  currency: string;
}

export interface ItemInput {
  type: ItemType;
  status: ItemStatus;
  title: string;
  day?: string | null;
  startTime?: string | null;
  location?: string | null;
  url?: string | null;
  notes?: string | null;
  estimatedCents?: number | null;
}

export interface ExpenseInput {
  title: string;
  amountCents: number;
  paidBy: MemberId;
  shares: { memberId: MemberId; shareCents: number }[];
  splitType: SplitType;
  itemId?: string | null;
}

// ---------------------------------------------------------------- results

export type ApiErrorCode =
  | "not_implemented"
  | "not_found"
  | "forbidden"
  | "invalid"
  /** Signing in failed, or the session is no longer valid. */
  | "unauthenticated"
  /** Too many attempts; try again later. */
  | "rate_limited"
  | "profile_required"
  | "recovery_session_required"
  | "recovery_account_deleted"
  | "conflict"
  /** The server couldn't be reached, or failed. Nothing changed. */
  | "unavailable";

export interface ApiError {
  code: ApiErrorCode;
  message: string;
}

/** Every write returns a Result instead of throwing, so screens can show the message. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError };
