import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { readTripPreview } from "@/lib/api/sources/invite-reads";
import { anonymousVisitor, changeMembership, newUser, seedSettlement } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("rotates once at the expected revision and preserves the ledger and committed joins", async () => {
  const host = await newUser("Rotation organizer");
  const member = await newUser("Joined before rotation");
  const outsider = await newUser("Outsider");
  const visitor = anonymousVisitor();
  const trip = randomUUID();
  data(await host.client.rpc("create_trip", { p_trip_id: trip, p_name: "Rotation", p_currency: "CAD" }));
  const old = data(await host.client.rpc("get_trip_invite", { p_trip_id: trip }).single());
  const join = { p_invite_code: old.code, p_expected_user: member.id, p_request_id: randomUUID() };
  data(await member.client.rpc("join_trip", join));
  const item = data(await host.client.rpc("write_itinerary_item", {
    p_expected_currency: "CAD",
    p_trip_id: trip, p_actor_id: host.id, p_request_id: randomUUID(), p_item: { title: "Train", type: "transport" },
  }));
  const expense = data(await host.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: trip, p_actor_id: host.id, p_request_id: randomUUID(), p_title: "Tickets", p_item_id: item,
    p_member_ids: [host.id, member.id], p_paid_by: host.id, p_amount_cents: 101,
  }));
  await seedSettlement(trip, member.id, host.id, 1, false);
  const intent = { p_trip_id: trip, p_actor_id: host.id, p_request_id: randomUUID(), p_revision: old.revision };
  for (const actor of [member, outsider]) {
    expect((await actor.client.rpc("rotate_trip_invite", { ...intent, p_actor_id: actor.id })).error?.code).toBe("42501");
    expect((await actor.client.rpc("rotate_trip_invite", intent)).error?.code).toBe("42501");
  }
  expect((await visitor.rpc("rotate_trip_invite", intent)).error?.code).toBe("42501");
  expect((await host.client.rpc("reset_invite_code", { p_trip_id: trip })).error?.code).toBe("42501");
  expect((await host.client.from("trips").update({ invite_code: old.code }).eq("id", trip)).error?.code).toBe("42501");
  expect((await host.client.from("trips").select("invite_revision").eq("id", trip)).error?.code).toBe("42501");

  const other = { ...intent, p_request_id: randomUUID() };
  const pair = await Promise.all([
    host.client.rpc("rotate_trip_invite", intent), host.client.rpc("rotate_trip_invite", other),
  ]);
  const winner = pair[0].error ? other : intent;
  expect(pair.map(({ error }) => error?.code ?? "ok").sort()).toEqual(["PT409", "ok"]);
  expect(data(await host.client.rpc("rotate_trip_invite", winner))).toBe(2);
  expect((await host.client.rpc("rotate_trip_invite", { ...winner, p_revision: 2 })).error?.code).toBe("PT422");
  const current = data(await member.client.rpc("get_trip_invite", { p_trip_id: trip }).single());
  expect(current.code).toMatch(/^[0-9a-f]{32}$/);
  expect(current).not.toEqual(old);
  expect(await readTripPreview(visitor, old.code)).toBeNull();
  expect((await outsider.client.rpc("join_trip", { p_invite_code: old.code })).error?.code).toBe("PT404");
  expect(data(await outsider.client.rpc("join_trip", { p_invite_code: current.code }))).toBe(trip);

  expect(data(await member.client.rpc("join_trip", join))).toBe(trip);
  expect(data(await member.client.rpc("recover_invite_join", join))).toBe(trip);
  expect((await outsider.client.rpc("recover_invite_join", join)).data).toBeNull();
  expect((await visitor.rpc("recover_invite_join", join)).error?.code).toBe("42501");
  expect(data(await member.client.from("items").select("id").eq("id", item).single()).id).toBe(item);
  expect(data(await member.client.from("expenses").select("amount_cents").eq("id", expense).single()).amount_cents).toBe(101);
  expect(data(await member.client.from("settlements").select("amount_cents").eq("trip_id", trip))).toEqual([{ amount_cents: 1 }]);

  expect((await changeMembership(member.client, trip)).error).toBeNull();
  expect(data(await member.client.rpc("recover_invite_join", join))).toBe(trip);
  expect(data(await member.client.rpc("join_trip", join))).toBe(trip);
  expect(data(await member.client.from("trip_members").select("status").eq("trip_id", trip).eq("user_id", member.id).single()).status).toBe("left");
  expect(data(await member.client.rpc("get_trip_invite", { p_trip_id: trip }))).toEqual([]);
  expect((await member.client.rpc("rotate_trip_invite", { ...other, p_actor_id: member.id, p_revision: 2 })).error?.code).toBe("42501");

  expect(data(await host.client.rpc("rotate_trip_invite", { ...intent, p_request_id: randomUUID(), p_revision: 2 }))).toBe(3);
  expect(data(await host.client.rpc("rotate_trip_invite", winner))).toBe(2);
  expect(await readTripPreview(visitor, current.code)).toBeNull();
  const events = data(await host.client.from("activity").select("actor_id,summary,ref_id,expense_split")
    .eq("trip_id", trip).eq("action", "invite.rotated"));
  expect(events).toEqual(Array(2).fill({ actor_id: host.id, summary: "Reset the invite link", ref_id: null, expense_split: null }));
});

it("linearizes a concurrent old-code join and rotation", async () => {
  const host = await newUser("Host");
  const guest = await newUser("Guest");
  const trip = randomUUID();
  data(await host.client.rpc("create_trip", { p_trip_id: trip, p_name: "Race", p_currency: "CAD" }));
  const old = data(await host.client.rpc("get_trip_invite_code", { p_trip_id: trip }));
  const attempt = { p_invite_code: old, p_expected_user: guest.id, p_request_id: randomUUID() };
  const [joining, rotation] = await Promise.all([
    guest.client.rpc("join_trip", attempt),
    host.client.rpc("rotate_trip_invite", {
      p_trip_id: trip, p_actor_id: host.id, p_request_id: randomUUID(), p_revision: 1,
    }),
  ]);
  expect(data(rotation)).toBe(2);
  const outcome = await guest.client.rpc("recover_invite_join", attempt);
  expect(outcome.error).toBeNull();
  if (joining.error) {
    expect(joining.error.code).toBe("PT404");
    expect(outcome.data).toBeNull();
  } else {
    expect(joining.data).toBe(trip);
    expect(outcome.data).toBe(trip);
  }
  expect((await guest.client.rpc("join_trip", { ...attempt, p_request_id: randomUUID() })).error?.code).toBe("PT404");
});
