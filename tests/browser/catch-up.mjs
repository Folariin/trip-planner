import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
assert.equal(api, "http://127.0.0.1:54321");
const owner = createClient(api, key, { auth: { persistSession: false } });
const base = "http://127.0.0.1:3210";
const data = (reply) => { assert.equal(reply.error, null); return reply.data; };
const ownerId = data(await owner.auth.signInAnonymously()).user.id;
data(await owner.from("profiles").insert({ id: ownerId, display_name: "Trip Organizer" }).select("id").single());

async function trip(name) {
  const id = randomUUID();
  data(await owner.rpc("create_trip", { p_trip_id: id, p_name: name, p_currency: "CAD" }));
  const code = data(await owner.rpc("get_trip_invite_code", { p_trip_id: id }));
  return { id, invite: base + "/join/" + code };
}

const main = await trip("Alpine weekend");
const empty = await trip("Empty trip");
const expenseOnly = await trip("Expenses only");
const addItem = (title, status, estimatedCents) => owner.rpc("write_itinerary_item", { p_expected_currency: "CAD",
  p_trip_id: main.id, p_actor_id: ownerId, p_request_id: randomUUID(),
  p_item: { title, type: "activity", status, estimatedCents },
}).then(data);
await addItem("Everyone trail", "booked", 1501);
const selected = await addItem("Organizer-only transfer", "planned", 0);
const nobody = await addItem("Nobody picnic", "proposed", 300);
const linked = await addItem("Financial-only stop", "planned", 900);
for (const item of [selected, nobody, linked]) {
  data(await owner.rpc("set_item_participation", {
    p_item_id: item, p_user_id: ownerId, p_expected_user: ownerId, p_taking_part: false,
  }));
}
data(await owner.rpc("set_item_participation", {
  p_item_id: selected, p_user_id: ownerId, p_expected_user: ownerId, p_taking_part: true,
}));
const cost = (id, title, amount, extra = {}) => owner.rpc("create_expense", { p_expected_currency: "CAD",
  p_trip_id: id, p_actor_id: ownerId, p_request_id: randomUUID(), p_paid_by: ownerId,
  p_title: title, p_amount_cents: amount, p_member_ids: [ownerId], ...extra,
}).then(data);
const lodge = await cost(main.id, "Lodge deposit", 1001);
await cost(main.id, "Custom catering", 350, { p_custom_shares: [{ user_id: ownerId, share_cents: 350 }] });
await cost(expenseOnly.id, "Grocery receipt", 577);

const visible = (element) => element.waitFor({ state: "visible", timeout: 15_000 });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const app = await chromium.launch({ channel: "chrome" });
try {
  const mobile = await app.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  await mobile.addInitScript(() => {
    const repeat = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
  });
  const guest = await mobile.newPage();
  await guest.goto(main.invite);
  await guest.getByLabel("Your name").fill("Late Traveler");
  const attempted = guest.waitForRequest((request) => request.url().endsWith("/rest/v1/rpc/join_trip") && request.method() === "POST");
  await button(guest, "Join the trip").click();
  const jwt = (await (await attempted).allHeaders()).authorization.split(" ")[1];
  const visitor = createClient(api, key, { accessToken: async () => jwt });
  const user = data(await owner.auth.getUser(jwt));
  await guest.waitForURL("**/catch-up?joined=1");
  await visible(guest.getByRole("heading", { name: "Catch up on Alpine weekend" }));
  await visible(guest.getByText("Live updates connected", { exact: true }));
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await visible(guest.getByText("Estimated per person:", { exact: false }).first());
  await visible(guest.getByText("Nobody picnic", { exact: true }));
  const deposit = guest.getByRole("region", { name: "Preview joining equal splits" }).getByRole("article").filter({ hasText: "Lodge deposit" });
  await deposit.getByText("View before and after shares").click();
  await visible(deposit.getByRole("listitem").first());
  await visible(guest.getByText("Ask Trip Organizer to add you."));
  const shares = data(await owner.from("expense_shares").select("user_id,share_cents").eq("expense_id", lodge));
  assert.deepEqual(shares, [{ user_id: ownerId, share_cents: 1001 }]);

  await cost(main.id, "Trip souvenir", 200, {
    p_item_id: linked, p_member_ids: [ownerId, user.user.id],
    p_custom_shares: [{ user_id: ownerId, share_cents: 200 }, { user_id: user.user.id, share_cents: 0 }],
  });
  await visible(guest.getByText(/Your recorded share:.*\$0/));
  await link(guest, "See what applies to me").click();
  await guest.waitForURL("**/plan?mine=1");
  await visible(guest.getByText("Everyone trail", { exact: true }));
  await visible(guest.getByText("Financial-only stop", { exact: true }));
  assert.equal(await guest.getByText("Organizer-only transfer", { exact: true }).count(), 0);
  assert.equal(await guest.getByText("Nobody picnic", { exact: true }).count(), 0);
  await link(guest, "Catch up").click();
  await visible(guest.getByRole("heading", { name: /Catch up on Alpine weekend/ }));
  await link(guest, "Skip to Plan").click();
  await guest.waitForURL("**/plan");
  await guest.goto(main.invite);
  await guest.waitForURL("**/plan");

  const membership = await visitor.from("trip_members").select("revision").eq("trip_id", main.id).eq("user_id", user.user.id).single();
  assert.equal(membership.error, null);
  assert.equal((await visitor.rpc("write_trip_membership", {
    p_trip_id: main.id, p_actor_id: user.user.id, p_request_id: crypto.randomUUID(), p_revision: membership.data.revision,
  })).error, null);
  await guest.goto(base + "/trips/" + main.id + "/catch-up");
  await guest.waitForURL("**/former");
  await visible(guest.getByText(/You’ve left this trip/));
  await visible(guest.getByRole("region", { name: "Your recorded balance" }));
  assert.equal(await guest.getByLabel("Select Lodge deposit").count(), 0);
  await guest.goto(main.invite);
  await button(guest, "Rejoin the trip").click();
  await guest.waitForURL("**/catch-up?joined=1");
  await visible(guest.getByText(/Your recorded share:.*\$0/));

  await guest.goto(empty.invite);
  await button(guest, "Join the trip").click();
  await guest.waitForURL("**/plan");
  await guest.goto(expenseOnly.invite);
  await button(guest, "Join the trip").click();
  await guest.waitForURL("**/catch-up?joined=1");
  await visible(guest.getByRole("region", { name: "Recorded expenses" }).getByRole("heading", { name: "Grocery receipt" }));
  console.log("PASS mobile join, Realtime recorded shares, Plan filter, skip and revisit, former-member and rejoin access, empty and expense-only routing");
} finally {
  await app.close();
}
