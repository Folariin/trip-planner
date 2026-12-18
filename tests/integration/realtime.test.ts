import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { changeMembership, anonymousVisitor, newUser, type TestClient } from "./local-stack";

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

  function watch(client: TestClient, tripId?: string) {
    const events: string[] = [];
    const channel = client.channel("test:" + randomUUID(), { config: { postgres_changes_options: { wait: true } } });
    subscriptions.push({ client, channel });
    const ready = new Promise<void>((resolve, reject) => {
      channel.on("postgres_changes", {
        event: "INSERT", schema: "public", table: "activity", ...(tripId && { filter: "trip_id=eq." + tripId }),
      }, (event) => events.push(String(event.new.action))).on("postgres_changes", {
        event: "INSERT", schema: "public", table: "trip_member_updates", ...(tripId && { filter: "trip_id=eq." + tripId }),
      }, (event) => events.push("scoped:" + event.new.kind)).subscribe((status, error) => {
        if (status === "SUBSCRIBED") resolve();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") reject(new Error(status, { cause: error }));
      });
    });
    return { events, ready };
  }

  try {
    const own = watch(owner.client, trip);
    const member = watch(guest.client, trip);
    const wrongTrip = watch(guest.client, otherTrip);
    const unrelated = watch(outsider.client);
    // Deliberately unfiltered to detect even empty authorization envelopes.
    const signedOut = watch(visitor);
    await Promise.all([own.ready, member.ready, wrongTrip.ready, unrelated.ready, signedOut.ready]);
    const item = data(await owner.client.rpc("write_itinerary_item", {
      p_expected_currency: "CAD",
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(),
      p_item: { title: "Museum", type: "activity", status: "planned", estimatedCents: 40000 },
    }));
    const committed = data(await guest.client.from("activity").select("action").eq("trip_id", trip).eq("action", "item.created"));
    expect(committed).toEqual([{ action: "item.created" }]);
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.created");
    data(await guest.client.rpc("set_item_participation", {
      p_item_id: item, p_expected_user: guest.id, p_user_id: guest.id, p_taking_part: false,
    }));
    await expect.poll(() => own.events, { timeout: 8_000 }).toContain("item.participation_changed");
    // The only authorized guest channel stays attached after an Auth refresh.
    expect((await guest.client.auth.refreshSession()).error).toBeNull();
    data(await owner.client.rpc("write_itinerary_item", {
      p_expected_currency: "CAD",
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_item_id: item, p_revision: 1,
      p_item: { title: "Museum updated", type: "activity", status: "booked", estimatedCents: 40000 },
    }));
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.updated");
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.status_changed");
    data(await owner.client.rpc("write_itinerary_item", {
      p_expected_currency: "CAD",
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_item_id: item, p_revision: 2,
    }));
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("item.deleted");
    expect((await changeMembership(guest.client, trip)).error).toBeNull();
    await expect.poll(() => own.events, { timeout: 8_000 }).toContain("member.left");
    await expect.poll(() => member.events, { timeout: 8_000 }).toContain("scoped:access");
    expect(member.events).not.toContain("member.left");
    data(await owner.client.rpc("write_itinerary_item", {
      p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_item: { title: "Private future item", type: "activity" },
    }));
    await expect.poll(() => own.events.filter((event) => event === "item.created").length).toBe(2);
    expect(member.events.filter((event) => event === "item.created")).toHaveLength(1);
    expect((await guest.client.rpc("write_itinerary_item", {
      p_expected_currency: "CAD",
      p_trip_id: trip, p_actor_id: guest.id, p_request_id: randomUUID(),
      p_item: { title: "Former member write", type: "activity", status: "planned" },
    })).error?.code).toBe("42501");
    data(await guest.client.rpc("join_trip", { p_invite_code: invite }));
    await expect.poll(() => own.events, { timeout: 8_000 }).toContain("member.rejoined");
    expect(data(await visitor.from("activity").select("id"))).toEqual([]);
    expect((await visitor.from("activity").select("trip_id")).error?.code).toBe("42501");
    expect(wrongTrip.events).toEqual([]);
    expect(unrelated.events).toEqual([]);
    expect(signedOut.events).toEqual([]);
  } finally {
    await Promise.all(subscriptions.map(({ client, channel }) => client.removeChannel(channel)));
  }
}, 60_000);
