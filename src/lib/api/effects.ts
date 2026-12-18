/**
 * What happens after each write succeeds: the message to show, where to go
 * next, and whether to reload the current screen's data.
 *
 * Writes are stubbed today, so these only run once the API is connected, but
 * they're defined now so every screen behaves the same way when it is.
 * Screens use them through useMutation() in src/components/useMutation.ts.
 */

export interface SuccessEffect {
  message: string;
  /** Route to open next. Omitted = stay on this screen. */
  navigate?: string;
  /** Re-fetch server data (router.refresh()). Always true: every write changes something shown. */
  refresh: true;
}

const stay = (message: string): SuccessEffect => ({ message, refresh: true });
const go = (message: string, navigate: string): SuccessEffect => ({ message, navigate, refresh: true });

export const onSuccess = {
  // You
  saveMyName: ({ displayName }: { displayName: string }) => stay(`Saved. Hi, ${displayName}!`),

  // Trips and members
  createTrip: ({ id }: { id: string }) => go("Trip created", `/trips/${id}/people`),
  updateTrip: () => stay("Trip updated"),
  deleteTrip: () => go("Trip deleted", "/"),
  joinTrip: ({ tripId }: { tripId: string }) => go("You’re in!", `/trips/${tripId}/catch-up?joined=1`),
  writeTripMembership: (roleChange: boolean) => stay(roleChange ? "Organizer role updated." : "You left the trip. Your financial history stays available."),
  resetInviteCode: () => stay("Invite reset confirmed. The old link no longer works."),
  recoverInviteJoin: ({ tripId }: { tripId: string }) => go("Earlier join recovered", `/trips/${tripId}/people`),
  linkEmail: () => stay("Email linked. Your trips are safe."),

  // Planning
  writeItem: (action: "create" | "update" | "delete") => stay({
    create: "Added to the plan",
    update: "Plan updated",
    delete: "Removed from the plan. Any costs were kept.",
  }[action]),
  setParticipation: (takingPart: boolean, own = true) => stay(own ? takingPart ? "You’re in" : "You’re out" : "Participants updated"),

  // Money
  writeExpense: (tripId: string, operation?: "create" | "update" | "delete") =>
    go(operation === "delete" ? "Cost deleted" : operation === "update" ? "Cost updated" : "Cost saved", `/trips/${tripId}/money`),
  createExpense: (tripId: string) => go("Cost saved", `/trips/${tripId}/money`),
  updateExpense: () => stay("Cost updated"),
  deleteExpense: () => stay("Cost deleted"),
  writeExpenseEnrollment: (remove: boolean) => stay(remove ? "Participant removed. Shares updated." : "Expense shares recorded."),
  writeSettlement: (operation: "record" | "confirm" | "cancel") => stay({
    record: "Payment recorded. Waiting for receipt confirmation.",
    confirm: "Payment confirmed",
    cancel: "Payment cancelled",
  }[operation]),
} satisfies Record<string, (...args: never[]) => SuccessEffect>;
