import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

const { chromium } = createRequire(import.meta.url)("playwright");
const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(api, "http://127.0.0.1:54321");
const base = "http://127.0.0.1:3210";
const mobile = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
const exact = { exact: true };
const button = (page, name) => page.getByRole("button", { name, exact: true });
const tab = (page, name) => page.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name, exact: true });
const visible = (element) => element.waitFor({ state: "visible", timeout: 15_000 });
const live = (page) => visible(page.getByText("Live updates connected", exact));
const data = (reply) => { assert.equal(reply.error, null, reply.error?.message); return reply.data; };
const browser = await chromium.launch({ channel: "chrome" });

try {
  async function context(permissions = []) {
    const session = await browser.newContext({ ...mobile, permissions });
    await session.addInitScript(() => {
      const repeat = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
    });
    return session;
  }
  async function client(request) {
    const jwt = (await request.allHeaders()).authorization.split(" ")[1];
    return createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { accessToken: async () => jwt });
  }
  const organizer = await (await context(["clipboard-read", "clipboard-write"])).newPage();
  const member = await (await context()).newPage();
  await organizer.goto(base + "/trips/new");
  await organizer.locator("#trip-name").fill("Mobile financial checks");
  await organizer.locator("#trip-currency").selectOption("CAD");
  await button(organizer, "Create trip").click();
  await organizer.getByLabel("Your name", exact).fill("Trip Organizer");
  const creation = organizer.waitForRequest((request) => request.url().endsWith("/rpc/create_trip"));
  await button(organizer, "Save").click();
  const createRequest = await creation;
  const trip = createRequest.postDataJSON().p_trip_id;
  const payer = createRequest.postDataJSON().p_expected_creator;
  const ownerClient = await client(createRequest);
  await organizer.waitForURL("**/people");
  await button(organizer, "Copy invite link").click();
  await member.goto(await organizer.evaluate(() => navigator.clipboard.readText()));
  await member.getByLabel("Your name", exact).fill("Cost Recorder");
  const joining = member.waitForRequest((request) => request.url().endsWith("/rpc/join_trip"));
  await button(member, "Join the trip").click();
  const joinRequest = await joining;
  const recorder = joinRequest.postDataJSON().p_expected_user;
  const memberClient = await client(joinRequest);
  await member.waitForURL("**/plan");

  await member.goto(base + `/trips/${trip}/add-cost`);
  await live(member);
  await member.locator("#cost-title").fill("CAD draft");
  await button(member, "1").click();
  await button(organizer, "Edit trip").click();
  await organizer.getByRole("combobox").selectOption("EUR");
  await button(organizer, "Save trip details").click();
  await visible(button(member, "Clear amounts and use EUR"));
  assert.equal(await member.locator("#cost-title").inputValue(), "CAD draft");
  assert.equal(await button(member, "Save · You paid").isDisabled(), true);
  await button(member, "Clear amounts and use EUR").click();
  assert.equal(await button(member, "Save · You paid").isDisabled(), true);

  const item = data(await ownerClient.rpc("write_itinerary_item", {
    p_trip_id: trip, p_actor_id: payer, p_request_id: randomUUID(), p_expected_currency: "EUR",
    p_item: { title: "Room", type: "stay", status: "booked", estimatedCents: 20000 },
  }));
  const expense = data(await memberClient.rpc("create_expense", {
    p_trip_id: trip, p_actor_id: recorder, p_request_id: randomUUID(), p_expected_currency: "EUR",
    p_title: "Deposit", p_paid_by: payer, p_amount_cents: 1, p_member_ids: [recorder], p_item_id: item,
  }));
  const before = { [recorder]: 1, [payer]: 0 };
  data(await ownerClient.rpc("write_expense_enrollment", {
    p_trip_id: trip, p_actor_id: payer, p_request_id: randomUUID(),
    p_changes: [{ expenseId: expense, revision: 1, shares: before }],
  }));
  await tab(organizer, "Money").click();
  await live(organizer);
  await member.goto(base + `/trips/${trip}/add-cost?expense=${expense}`);
  await member.locator("#cost-title").fill("Deposit corrected");
  const split = member.getByRole("group", { name: /split between/i });
  const memberChip = split.getByRole("button", { name: "Trip Organizer", exact: true, pressed: true });
  assert.equal(await memberChip.isDisabled(), true);
  let sent;
  await member.route("**/rest/v1/rpc/update_expense", async (route) => {
    sent = route.request().postDataJSON();
    assert.equal((await route.fetch()).status(), 200);
    await route.abort();
  }, { times: 1 });
  await button(member, "Save · Trip Organizer paid").click();
  await visible(member.getByText("We couldn’t tell if that went through. Check the latest before trying again.", exact));
  await visible(organizer.getByText("Deposit corrected", exact));
  await member.reload();
  const retry = member.waitForRequest((request) => request.url().endsWith("/rpc/update_expense"));
  await button(member, "Retry this cost").click();
  assert.deepEqual((await retry).postDataJSON(), sent);
  await member.waitForURL("**/money");
  const shares = data(await ownerClient.from("expense_shares").select("user_id,share_cents").eq("expense_id", expense));
  assert.deepEqual(Object.fromEntries(shares.map((row) => [row.user_id, row.share_cents])), before);

  await tab(organizer, "Plan").click();
  await visible(organizer.getByText(/Recorded so far .* Item estimate/));
  await tab(organizer, "Overview").click();
  await visible(organizer.getByText("Group recorded spending", exact));
  await visible(organizer.getByText("Your confirmed balance", exact));
  console.log("PASS mobile currency re-entry, recorder guard, exact share recovery, Realtime and cost presentation");
} finally {
  await browser.close();
}
