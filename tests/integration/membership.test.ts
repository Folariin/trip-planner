import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { writeSupabaseMembership } from "@/lib/api/sources/membership-writes";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { computeBalances } from "@/lib/balances";
import { participantsFor } from "@/lib/budget";
import type { Database } from "@/lib/supabase/database.types";
import { anonymousVisitor, changeMembership, localStack, newUser, seedSettlement } from "./local-stack";

function value<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("keeps the ledger across departure, records targeted notices and reactivates the original member", async () => {
  const owner = await newUser("Organizer");
  const debtor = await newUser("Debtor");
  const creditor = await newUser("Payer");
  const unrelated = await newUser("Outsider");
  const tripId = randomUUID();
  value(await owner.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Leaving", p_currency: "CAD" }));
  const invite = value(await owner.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  const originalInvite = { p_invite_code: invite, p_expected_user: debtor.id, p_request_id: randomUUID() };
  value(await debtor.client.rpc("join_trip", originalInvite));
  value(await creditor.client.rpc("join_trip", { p_invite_code: invite }));
  const item = async (title: string) => value(await owner.client.rpc("write_itinerary_item", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_item: { title, type: "activity", status: "planned" },
  }));
  const everyone = await item("Everyone");
  const explicit = await item("Selected");
  value(await owner.client.rpc("set_item_participation", {
    p_item_id: explicit, p_expected_user: owner.id, p_user_id: owner.id, p_taking_part: false,
  }));
  const expenseId = value(await owner.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: "Tickets", p_amount_cents: 1001,
    p_paid_by: creditor.id, p_member_ids: [debtor.id], p_item_id: everyone,
  }));
  await seedSettlement(tripId, debtor.id, creditor.id, 101, true);
  await seedSettlement(tripId, debtor.id, creditor.id, 200, false);
  const reads = tripReads(owner.client);
  const before = await reads.listExpenses(tripId), payments = await reads.listSettlements(tripId);
  const original = (await reads.getTrip(tripId))!.members.find((member) => member.id === debtor.id)!;
  const request = { tripId, actorId: debtor.id, requestId: randomUUID(), revision: original.revision! };

  const { data: { session } } = await debtor.client.auth.getSession();
  if (!session) throw new Error("Missing departure test session");
  const { url, key } = localStack();
  let dropped = false;
  const unreliable = createClient<Database>(url, key, {
    accessToken: async () => session.access_token,
    global: { fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (String(input).endsWith("/rpc/write_trip_membership") && response.ok) {
        dropped = true;
        throw new TypeError("Dropped successful departure reply");
      }
      return response;
    } },
  });
  expect(await writeSupabaseMembership(unrelated.client, request)).toMatchObject({ ok: false, error: { code: "forbidden" } });
  await expect(writeSupabaseMembership(unreliable, request)).rejects.toThrow("outcome is unknown");
  expect(dropped).toBe(true);
  expect(await writeSupabaseMembership(debtor.client, request)).toEqual({ ok: true, data: tripId });

  const historical = tripReads(debtor.client);
  expect(await historical.listExpenses(tripId)).toEqual([]);
  expect(await historical.listItems(tripId)).toEqual([]);
  expect(await historical.listSettlements(tripId)).toEqual(payments);
  expect(await historical.getFormerTrip(tripId)).toMatchObject({ netCents: -900 });
  const members = (await reads.getTrip(tripId))!.members;
  expect(members.find((member) => member.id === debtor.id)).toMatchObject({ status: "left", joinedAt: original.joinedAt, revision: 2 });
  const active = new Set(members.filter((member) => member.status === "active").map((member) => member.id));
  const items = await reads.listItems(tripId);
  expect(participantsFor(items.find((entry) => entry.id === everyone)!, active)).not.toContain(debtor.id);
  expect(items.find((entry) => entry.id === explicit)?.participantIds).toEqual([creditor.id]);
  const balance = computeBalances(members.map((member) => member.id), before, payments.filter((p) => p.confirmedAt));
  expect(balance.find((row) => row.memberId === debtor.id)?.netCents).toBe(-900);
  expect(balance.find((row) => row.memberId === creditor.id)?.netCents).toBe(900);
  const notices = value(await creditor.client.from("activity").select("actor_id,expense_split").eq("trip_id", tripId)
    .eq("action", "expense.participant_left").eq("expense_split->>payer", creditor.id));
  expect(notices).toEqual([{ actor_id: debtor.id, expense_split: {
    payer: creditor.id, member: debtor.id, before: { [debtor.id]: 1001 },
  } }]);
  expect((await debtor.client.rpc("set_item_participation", {
    p_item_id: everyone, p_expected_user: debtor.id, p_user_id: debtor.id, p_taking_part: true,
  })).error?.code).toBe("42501");
  expect((await debtor.client.rpc("write_expense_enrollment", {
    p_trip_id: tripId, p_actor_id: debtor.id, p_request_id: randomUUID(),
    p_changes: [{ expenseId, revision: 1, shares: {} }],
  })).error?.code).toBe("42501");
  expect((await debtor.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: debtor.id, p_request_id: randomUUID(), p_title: "Blocked", p_amount_cents: 50,
    p_paid_by: debtor.id, p_member_ids: [debtor.id],
  })).error?.code).toBe("42501");

  value(await debtor.client.rpc("join_trip", originalInvite));
  expect(await historical.getTrip(tripId)).toBeNull();
  const rejoin = { ...originalInvite, p_request_id: randomUUID() };
  await Promise.all([debtor.client.rpc("join_trip", rejoin), debtor.client.rpc("join_trip", rejoin)]).then((results) => results.forEach(value));
  expect(await writeSupabaseMembership(debtor.client, request)).toEqual({ ok: true, data: tripId });
  const rejoined = (await historical.getTrip(tripId))!.members.filter((member) => member.id === debtor.id);
  expect(rejoined).toEqual([{ ...original, revision: 3 }]);
  expect((await historical.listItems(tripId)).find((entry) => entry.id === explicit)?.participantIds).toEqual([creditor.id]);
  expect(await historical.listExpenses(tripId)).toEqual(before);
  expect(await historical.listSettlements(tripId)).toEqual(payments);
  const events = value(await debtor.client.from("activity").select("action,actor_id").eq("trip_id", tripId)
    .eq("actor_id", debtor.id).in("action", ["member.left", "member.rejoined"]).order("id"));
  expect(events.map((event) => event.action)).toEqual(["member.left", "member.rejoined"]);

  expect((await changeMembership(creditor.client, tripId)).error).toBeNull();
  const formerCredit = tripReads(creditor.client);
  expect(await formerCredit.getTrip(tripId)).toBeNull();
  expect(await formerCredit.listExpenses(tripId)).toEqual([]);
  expect(await formerCredit.getFormerTrip(tripId)).toMatchObject({ netCents: 900, paidCents: 1001 });
  const pending = payments.find((payment) => payment.confirmedAt === null)!;
  expect((await creditor.client.rpc("write_settlement", {
    p_trip_id: tripId, p_actor_id: creditor.id, p_request_id: randomUUID(), p_operation: "confirm", p_settlement_id: pending.id,
  })).error).toBeNull();
}, 45_000);

it("serializes organizer changes and never restores a former organizer's role", async () => {
  const owner = await newUser("First organizer");
  const peer = await newUser("Second organizer");
  const tripId = randomUUID();
  value(await owner.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Handover", p_currency: "CAD" }));
  const invite = value(await owner.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  value(await peer.client.rpc("join_trip", { p_invite_code: invite }));
  expect((await changeMembership(owner.client, tripId)).error?.code).toBe("PT412");
  expect((await changeMembership(peer.client, tripId, peer.id, "organizer")).error?.code).toBe("42501");
  expect((await anonymousVisitor().rpc("write_trip_membership", {
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_revision: 1,
  })).error?.code).toBe("42501");
  value(await changeMembership(owner.client, tripId, peer.id, "organizer"));
  const [ownerDemotes, peerDemotes] = await Promise.all([
    changeMembership(owner.client, tripId, owner.id, "member"), changeMembership(peer.client, tripId, peer.id, "member"),
  ]);
  expect([ownerDemotes, peerDemotes].filter((response) => !!response.data)).toHaveLength(1);
  expect([ownerDemotes, peerDemotes].find((response) => response.error)?.error?.code).toBe("PT412");
  const remaining = ownerDemotes.data ? peer : owner;
  const demoted = ownerDemotes.data ? owner : peer;
  value(await changeMembership(remaining.client, tripId, demoted.id, "organizer"));
  value(await changeMembership(remaining.client, tripId));
  value(await remaining.client.rpc("join_trip", { p_invite_code: invite }));
  const members = (await tripReads(demoted.client).getTrip(tripId))!.members;
  expect(members.filter((member) => member.role === "organizer" && member.status === "active").map((member) => member.id)).toEqual([demoted.id]);
  expect(members.find((member) => member.id === remaining.id)).toMatchObject({ status: "active", role: "member" });
}, 45_000);

it("serializes departure with an expense correction that tries to add the departing member", async () => {
  const owner = await newUser("Concurrent payer");
  const guest = await newUser("Concurrent departure");
  const tripId = randomUUID();
  value(await owner.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Concurrent trip", p_currency: "CAD" }));
  const invite = value(await owner.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  value(await guest.client.rpc("join_trip", { p_invite_code: invite }));
  const expense = value(await owner.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: "Ferry",
    p_amount_cents: 1001, p_paid_by: owner.id, p_member_ids: [owner.id],
  }));
  const [editable, departed] = await Promise.all([
    owner.client.rpc("update_expense", {
      p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: "Ferry",
      p_expense_id: expense, p_revision: 1, p_amount_cents: 1001, p_paid_by: owner.id, p_member_ids: [owner.id, guest.id],
    }),
    guest.client.rpc("write_trip_membership", {
      p_trip_id: tripId, p_actor_id: guest.id, p_request_id: randomUUID(), p_revision: 1,
    }),
  ]);
  expect(departed.error).toBeNull();
  if (editable.error) expect(editable.error.code).toBe("22023");
  const [cost] = await tripReads(owner.client).listExpenses(tripId);
  expect(cost.amountCents).toBe(1001);
  expect(cost.shares.find((share) => share.memberId === guest.id)?.shareCents).toBe(editable.error ? undefined : 500);
  const notices = value(await owner.client.from("activity").select("actor_id").eq("trip_id", tripId)
    .eq("action", "expense.participant_left").eq("ref_id", expense));
  expect(notices).toEqual(editable.error ? [] : [{ actor_id: guest.id }]);
}, 45_000);
