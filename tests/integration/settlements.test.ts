import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { writeSupabaseSettlement } from "@/lib/api/sources/settlement-writes";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { summarizeBalances } from "@/lib/balances";
import type { Database } from "@/lib/supabase/database.types";
import { changeMembership, anonymousVisitor, localStack, newUser } from "./local-stack";

it("serializes payment records on the ledger, recovers retries and keeps immutable history", async () => {
  const recipient = await newUser("Creditor");
  const sender = await newUser("Former debtor");
  const bystander = await newUser("Bystander");
  const trip = randomUUID();
  const otherTrip = randomUUID();
  for (const id of [trip, otherTrip]) {
    expect((await recipient.client.rpc("create_trip", { p_trip_id: id, p_name: "Settlement ledger", p_currency: "CAD" })).error).toBeNull();
  }
  const invite = await recipient.client.rpc("get_trip_invite_code", { p_trip_id: trip });
  for (const member of [sender, bystander]) {
    expect((await member.client.rpc("join_trip", { p_invite_code: invite.data! })).error).toBeNull();
  }
  expect((await recipient.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: trip, p_actor_id: recipient.id, p_request_id: randomUUID(), p_title: "Rental",
    p_amount_cents: 1001, p_paid_by: recipient.id, p_member_ids: [sender.id],
  })).error).toBeNull();
  expect((await changeMembership(sender.client, trip)).error).toBeNull();

  const read = tripReads(sender.client);
  const record = (amountCents: number) => ({
    p_trip_id: trip, p_actor_id: sender.id, p_request_id: randomUUID(),
    p_operation: "record", p_to_user: recipient.id, p_amount_cents: amountCents,
  });
  for (const amount of [0, -1, 1002]) {
    expect((await sender.client.rpc("write_settlement", record(amount))).error?.code).toBe(amount > 0 ? "PT409" : "22023");
  }
  expect((await sender.client.rpc("write_settlement", { ...record(1), p_to_user: sender.id })).error?.code).toBe("22023");
  expect((await sender.client.rpc("write_settlement", { ...record(1), p_trip_id: otherTrip })).error?.code).toBe("42501");
  expect((await bystander.client.rpc("write_settlement", record(1))).error?.code).toBe("42501");
  expect((await anonymousVisitor().rpc("write_settlement", record(1))).error?.code).toBe("42501");
  const competing = await Promise.all([
    sender.client.rpc("write_settlement", record(600)), sender.client.rpc("write_settlement", record(601)),
  ]);
  expect(competing.filter((result) => result.data)).toHaveLength(1);
  expect(competing.find((result) => result.error)?.error?.code).toBe("PT409");
  const contested = competing.find((result) => result.data)!.data!;
  const action = (operation: string, actor: string, payment: string) => ({
    p_trip_id: trip, p_actor_id: actor, p_request_id: randomUUID(), p_operation: operation, p_settlement_id: payment,
  });
  expect((await sender.client.rpc("write_settlement", action("confirm", sender.id, contested))).error?.code).toBe("42501");
  expect((await bystander.client.rpc("write_settlement", action("cancel", bystander.id, contested))).error?.code).toBe("42501");
  const race = await Promise.all([
    recipient.client.rpc("write_settlement", action("confirm", recipient.id, contested)),
    sender.client.rpc("write_settlement", action("cancel", sender.id, contested)),
  ]);
  expect(race.filter((result) => result.data)).toHaveLength(1);
  expect(race.find((result) => result.error)?.error?.code).toBe("PT409");

  const { url, key } = localStack();
  const { data: { session } } = await sender.client.auth.getSession();
  if (!session) throw new Error("Missing sender session");
  let dropped = false;
  const unreliable = createClient<Database>(url, key, {
    accessToken: async () => session.access_token,
    global: { fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (String(input).endsWith("/rpc/write_settlement") && response.ok) {
        dropped = true;
        throw new TypeError("Dropped the successful response");
      }
      return response;
    } },
  });
  const request = { tripId: trip, actorId: sender.id, requestId: randomUUID(),
    operation: "record" as const, toUser: recipient.id, amountCents: 199 };
  await expect(writeSupabaseSettlement(unreliable, request)).rejects.toThrow("outcome is unknown");
  expect(dropped).toBe(true);
  const recovered = await writeSupabaseSettlement(sender.client, request);
  expect(recovered.ok).toBe(true);
  if (!recovered.ok) throw new Error("Failed to recover payment");
  expect(await writeSupabaseSettlement(sender.client, { ...request, amountCents: 198 }))
    .toMatchObject({ ok: false, error: { code: "conflict" } });
  expect((await sender.client.rpc("write_settlement", record(199))).error?.code).toBe("PT409");

  const cancelled = action("cancel", recipient.id, recovered.data.id);
  expect((await recipient.client.rpc("write_settlement", cancelled)).data).toBe(recovered.data.id);
  expect((await recipient.client.rpc("write_settlement", cancelled)).data).toBe(recovered.data.id);
  const legitimate = await sender.client.rpc("write_settlement", record(199));
  expect(legitimate.error).toBeNull();
  const confirm = action("confirm", recipient.id, legitimate.data!);
  expect((await recipient.client.rpc("write_settlement", { ...confirm, p_trip_id: otherTrip })).error?.code).toBe("42501");
  for (const result of await Promise.all([
    recipient.client.rpc("write_settlement", confirm),
    recipient.client.rpc("write_settlement", { ...confirm, p_request_id: randomUUID() }),
  ])) expect(result.data).toBe(legitimate.data);
  const history = await read.listSettlements(trip);
  expect(history).toHaveLength(3);
  expect(history.find((row) => row.id === recovered.data.id)?.cancelledAt).toBeTruthy();
  const activeRead = tripReads(recipient.client);
  const ledger = summarizeBalances([sender.id, recipient.id], await activeRead.listExpenses(trip), history);
  const confirmed = history.reduce((sum, row) => sum + (row.confirmedAt ? row.amountCents : 0), 0);
  expect(ledger.balances.find((row) => row.memberId === sender.id)?.netCents).toBe(confirmed - 1001);
  expect(await read.getFormerTrip(trip)).toMatchObject({ netCents: confirmed - 1001, shareCents: 1001 });
  expect(ledger.pending).toEqual([]);
  const event = await recipient.client.from("activity").select("id", { count: "exact", head: true })
    .eq("trip_id", trip).eq("action", "settlement.confirmed").eq("ref_id", legitimate.data!);
  expect(event.count).toBe(1);
}, 45_000);

it("allows a former recipient to confirm a payment on their historical balance", async () => {
  const organizer = await newUser("Organizer");
  const creditor = await newUser("Former creditor");
  const trip = randomUUID();
  expect((await organizer.client.rpc("create_trip", { p_trip_id: trip, p_name: "Former creditor", p_currency: "CAD" })).error).toBeNull();
  const invite = await organizer.client.rpc("get_trip_invite_code", { p_trip_id: trip });
  expect((await creditor.client.rpc("join_trip", { p_invite_code: invite.data! })).error).toBeNull();
  expect((await organizer.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: trip, p_actor_id: organizer.id, p_request_id: randomUUID(), p_title: "Lunch",
    p_amount_cents: 501, p_paid_by: creditor.id, p_member_ids: [organizer.id],
  })).error).toBeNull();
  expect((await changeMembership(creditor.client, trip)).error).toBeNull();
  const payment = await organizer.client.rpc("write_settlement", {
    p_trip_id: trip, p_actor_id: organizer.id, p_request_id: randomUUID(), p_operation: "record",
    p_to_user: creditor.id, p_amount_cents: 501,
  });
  expect(payment.error).toBeNull();
  expect((await creditor.client.rpc("write_settlement", {
    p_trip_id: trip, p_actor_id: creditor.id, p_request_id: randomUUID(), p_operation: "confirm", p_settlement_id: payment.data!,
  })).error).toBeNull();
});

it("reserves the recipient credit across concurrent payments from different members", async () => {
  const creditor = await newUser("Reserved creditor");
  const secondCreditor = await newUser("Other creditor");
  const first = await newUser("First debtor");
  const second = await newUser("Second debtor");
  const trip = randomUUID();
  expect((await creditor.client.rpc("create_trip", { p_trip_id: trip, p_name: "Reservations", p_currency: "CAD" })).error).toBeNull();
  const invite = await creditor.client.rpc("get_trip_invite_code", { p_trip_id: trip });
  for (const member of [first, second, secondCreditor]) {
    expect((await member.client.rpc("join_trip", { p_invite_code: invite.data! })).error).toBeNull();
  }
  for (const [paidBy, owes] of [[creditor.id, first.id], [secondCreditor.id, second.id]]) {
    expect((await creditor.client.rpc("create_expense", {
      p_expected_currency: "CAD",
      p_trip_id: trip, p_actor_id: creditor.id, p_request_id: randomUUID(), p_title: "Trip cost",
      p_amount_cents: 500, p_paid_by: paidBy, p_member_ids: [owes],
    })).error).toBeNull();
  }
  const send = (actor: typeof first, toUser: string) => actor.client.rpc("write_settlement", {
    p_trip_id: trip, p_actor_id: actor.id, p_request_id: randomUUID(), p_operation: "record",
    p_to_user: toUser, p_amount_cents: 500,
  });
  const outcomes = await Promise.all([send(first, creditor.id), send(second, creditor.id)]);
  expect(outcomes.filter((result) => result.data)).toHaveLength(1);
  expect(outcomes.find((result) => result.error)?.error?.code).toBe("PT409");
  expect((await send(outcomes[0].data ? second : first, secondCreditor.id)).error).toBeNull();
});
