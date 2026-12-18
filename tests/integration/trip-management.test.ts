import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { readActivityPage } from "@/lib/api/sources/activity-reads";
import { anonymousVisitor, changeMembership, newUser, seedSettlement } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("guards trip mutations, preserves dates and recovers the exact edit once", async () => {
  const owner = await newUser("Trip owner");
  const guest = await newUser("Trip guest");
  const outsider = await newUser("Trip outsider");
  const trip = randomUUID();
  data(await owner.client.rpc("create_trip", { p_trip_id: trip, p_name: "Paris", p_currency: "EUR" }));
  const code = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: trip }));
  data(await guest.client.rpc("join_trip", { p_invite_code: code }));
  for (const client of [anonymousVisitor(), outsider.client, guest.client, owner.client]) {
    expect((await client.from("trips").delete().eq("id", trip)).error?.code).toBe("42501");
    expect((await client.from("trips").update({ currency: "USD" }).eq("id", trip)).error?.code).toBe("42501");
  }

  const intent = {
    p_trip_id: trip, p_actor_id: guest.id, p_request_id: randomUUID(), p_revision: 1,
    p_name: "  A revised trip  ", p_currency: "CAD", p_start_date: "2027-04-10", p_end_date: "2027-04-12",
  };
  expect((await anonymousVisitor().rpc("update_trip", intent)).error?.code).toBe("42501");
  expect((await outsider.client.rpc("update_trip", { ...intent, p_actor_id: outsider.id })).error?.code).toBe("42501");
  expect((await owner.client.rpc("update_trip", intent)).error?.code).toBe("42501");
  for (const bad of [{ p_name: "\u200b" }, { p_currency: "JPY" }, { p_end_date: "2027-04-09" }]) {
    expect((await guest.client.rpc("update_trip", { ...intent, ...bad })).error?.code).toBe("22023");
  }

  const item = data(await owner.client.rpc("write_itinerary_item", {
    p_expected_currency: "EUR",
    p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(),
    p_item: { title: "First night", type: "stay", day: "2027-04-01" },
  }));
  // Ignore the successful response, then retry the original request.
  await guest.client.rpc("update_trip", intent).then(() => undefined);
  expect(data(await guest.client.rpc("update_trip", intent))).toBe(2);
  expect((await guest.client.rpc("update_trip", { ...intent, p_name: "Changed retry" })).error?.code).toBe("PT410");
  expect(data(await owner.client.from("items").select("day").eq("id", item).single()).day).toBe("2027-04-01");

  const competitors = await Promise.all(["First edit", "Second edit"].map((p_name) =>
    owner.client.rpc("update_trip", { ...intent, p_actor_id: owner.id, p_revision: 2, p_request_id: randomUUID(), p_name })));
  expect(competitors.map(({ error }) => error?.code ?? "ok").sort()).toEqual(["PT409", "ok"]);
  expect(data(await guest.client.rpc("update_trip", intent))).toBe(2);

  expect((await changeMembership(guest.client, trip)).error).toBeNull();
  expect(data(await guest.client.rpc("update_trip", intent))).toBe(2);
  expect((await guest.client.rpc("update_trip", { ...intent, p_request_id: randomUUID(), p_revision: 3 })).error?.code).toBe("42501");
  expect((await guest.client.from("trips").delete().eq("id", trip)).error?.code).toBe("42501");
  const edits = (await readActivityPage(owner.client, trip)).events.filter((event) => event.action === "trip.updated");
  expect(edits).toHaveLength(2);
  expect(edits).toEqual(expect.arrayContaining([
    expect.objectContaining({ actorId: guest.id, summary: "Changed name, dates, currency" }),
    expect.objectContaining({ actorId: owner.id, summary: "Changed name" }),
  ]));
});

it("locks currency on even a zero estimate, any settlement, and the first concurrent expense", async () => {
  const owner = await newUser("Trip treasurer");
  const guest = await newUser("Trip guest");
  async function create() {
    const trip = randomUUID();
    data(await owner.client.rpc("create_trip", { p_trip_id: trip, p_name: "Trip", p_currency: "EUR" }));
    return trip;
  }
  const currency = (p_trip_id: string) => owner.client.rpc("update_trip", {
    p_trip_id, p_actor_id: owner.id, p_request_id: randomUUID(), p_revision: 1, p_name: "Trip", p_currency: "CAD",
  });

  const estimates = await create();
  const item = data(await owner.client.rpc("write_itinerary_item", {
    p_expected_currency: "EUR",
    p_trip_id: estimates, p_actor_id: owner.id, p_request_id: randomUUID(),
    p_item: { title: "Free hike", type: "activity", estimatedCents: 0 },
  }));
  expect((await currency(estimates)).error?.code).toBe("PT412");
  data(await owner.client.rpc("write_itinerary_item", {
    p_expected_currency: "EUR",
    p_trip_id: estimates, p_actor_id: owner.id, p_request_id: randomUUID(), p_item_id: item, p_revision: 1,
    p_item: { title: "Free hike", type: "activity" },
  }));
  expect(data(await currency(estimates))).toBe(2);

  const payments = await create();
  const code = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: payments }));
  data(await guest.client.rpc("join_trip", { p_invite_code: code }));
  await seedSettlement(payments, guest.id, owner.id, 1, false);
  expect((await currency(payments)).error?.code).toBe("PT412");

  const race = await create();
  const [edit, expense] = await Promise.all([currency(race), owner.client.rpc("create_expense", {
    p_expected_currency: "EUR",
    p_trip_id: race, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: "First cost",
    p_amount_cents: 101, p_paid_by: owner.id, p_member_ids: [owner.id],
  })]);
  const current = data(await owner.client.from("trips").select("currency,revision").eq("id", race).single());
  if (edit.error) {
    data(expense);
    expect(edit.error.code).toBe("PT412");
    expect(current).toEqual({ currency: "EUR", revision: 1 });
  } else {
    expect(expense.error?.code).toBe("PT422");
    expect(current).toEqual({ currency: "CAD", revision: 2 });
    data(await owner.client.rpc("create_expense", {
      p_trip_id: race, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: "Confirmed in CAD",
      p_amount_cents: 101, p_paid_by: owner.id, p_member_ids: [owner.id], p_expected_currency: "CAD",
    }));
  }
  const later = await owner.client.rpc("update_trip", {
    p_trip_id: race, p_actor_id: owner.id, p_request_id: randomUUID(), p_revision: current.revision,
    p_name: "Trip", p_currency: "USD",
  });
  expect(later.error?.code).toBe("PT412");
  expect(data(await owner.client.from("expenses").select("amount_cents").eq("trip_id", race))).toEqual([{ amount_cents: 101 }]);
});
