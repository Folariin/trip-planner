import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { anonymousVisitor, newUser, type TestClient } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("delivers committed trip invalidations to members, not outsiders or other trips", async () => {
  const owner = await newUser("Live owner");
  const guest = await newUser("Live guest");
  const outsider = await newUser("Unrelated");
  const visitor = anonymousVisitor();
  const trip = randomUUID();
  const otherTrip = randomUUID();
  data(await owner.client.rpc("create_trip", { p_trip_id: trip, p_name: "Live trip", p_currency: "CAD" }));
  data(await outsider.client.rpc("create_trip", { p_trip_id: otherTrip, p_name: "Other trip", p_currency: "CAD" }));
  const invite = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: trip }));
  data(await guest.client.rpc("join_trip", { p_invite_code: invite }));
  const subscriptions: { client: TestClient; channel: ReturnType<TestClient["channel"]> }[] = [];

  function watch(client: TestClient, tripId: string) {
    const events: string[] = [];
    const channel = client.channel("test:" + randomUUID());
    subscriptions.push({ client, channel });
    const ready = new Promise<void>((resolve, reject) => {
      channel.on("postgres_changes", {
        event: "INSERT", schema: "public", table: "activity", filter: "trip_id=eq." + tripId,
      }, (event) => events.push(String(event.new.action))).subscribe((status) => {
        if (status === "SUBSCRIBED") resolve();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") reject(new Error(status));
      });
    });
    return { events, ready };
  }

  try {
    const own = watch(owner.client, trip);
    const member = watch(guest.client, trip);
    const wrongTrip = watch(owner.client, otherTrip);
    const unrelated = watch(outsider.client, trip);
    const signedOut = watch(visitor, trip);
    await Promise.all([own.ready, member.ready, wrongTrip.ready, unrelated.ready, signedOut.ready]);
    const item = data(await owner.client.rpc("write_itinerary_item", {
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(),
      p_item: { title: "Museum", type: "activity", status: "planned", estimatedCents: 40000 },
    }));
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.created");
    data(await guest.client.rpc("set_item_participation", {
      p_item_id: item, p_expected_user: guest.id, p_user_id: guest.id, p_taking_part: false,
    }));
    await expect.poll(() => own.events, { timeout: 8_000 }).toContain("item.participation_changed");
    data(await owner.client.rpc("write_itinerary_item", {
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_item_id: item, p_revision: 1,
      p_item: { title: "Museum updated", type: "activity", status: "booked", estimatedCents: 40000 },
    }));
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.updated");
    data(await owner.client.rpc("write_itinerary_item", {
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_item_id: item, p_revision: 2,
    }));
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.deleted");
    expect((await guest.client.rpc("leave_trip", { p_trip_id: trip })).error).toBeNull();
    await expect.poll(() => own.events, { timeout: 8_000 }).toContain("member.left");
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("member.left");
    expect(wrongTrip.events).toEqual([]);
    expect(unrelated.events).toEqual([]);
    expect(signedOut.events).toEqual([]);
  } finally {
    await Promise.all(subscriptions.map(({ client, channel }) => client.removeChannel(channel)));
  }
}, 60_000);
