import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

// The browser harness provides Playwright on NODE_PATH and a disposable local fixture key.
const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(api, "http://127.0.0.1:54321");
assert.ok(process.env.SUPABASE_TEST_SERVICE_ROLE_KEY);

const local = createClient(api, process.env.SUPABASE_TEST_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const former = createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const base = "http://127.0.0.1:3210";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const money = (page) => page.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name: "Money", exact: true });
const suggestions = (page) => page.getByRole("region", { name: "Settle-up suggestions" });
const visible = (element) => element.waitFor({ state: "visible", timeout: 12_000 });
const link = (page, name) => page.getByRole("link", { name, exact: true });

async function record(page, title, digits) {
  await link(page, "Add a cost").click();
  await page.getByLabel("What was it for?").fill(title);
  for (const digit of digits) await button(page.getByRole("group", { name: "Amount keypad" }), digit).click();
  await button(page, "Save · You paid").click();
  await page.waitForURL("**/money");
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  const ownerContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const guestContext = await browser.newContext();
  for (const context of [ownerContext, guestContext]) {
    await context.addInitScript(() => {
      const repeat = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
    });
  }
  const owner = await ownerContext.newPage();
  const guest = await guestContext.newPage();
  await owner.goto(base + "/trips/new");
  await owner.locator("#trip-name").fill("Balance browser verification");
  await owner.locator("#trip-currency").selectOption("CAD");
  await button(owner, "Create trip").click();
  await owner.getByLabel("Your name", { exact: true }).fill("Ledger Owner");
  await button(owner, "Save").click();
  await owner.waitForURL("**/people");
  const tripId = new URL(owner.url()).pathname.split("/")[2];
  await button(owner, "Copy invite link").click();
  const invite = await owner.evaluate(() => navigator.clipboard.readText());

  const auth = await former.auth.signInAnonymously();
  assert.equal(auth.error, null);
  const joined = await former.rpc("join_trip", {
    p_invite_code: new URL(invite).pathname.split("/").at(-1), p_display_name: "Departing Traveler",
  });
  assert.equal(joined.error, null);
  assert.equal(joined.data, tripId);
  await guest.goto(invite);
  await guest.getByLabel("Your name", { exact: true }).fill("Ledger Guest");
  await button(guest, "Join the trip").click();
  await guest.waitForURL("**/plan");
  await money(guest).click();
  await visible(guest.getByText("Live updates connected", { exact: true }));
  await visible(suggestions(guest).getByText("No expenses yet. Everyone is settled."));

  await money(owner).click();
  await record(owner, "Shared room", "3000");
  const guestPayment = suggestions(guest).getByRole("listitem").filter({ hasText: "Ledger Guest pays Ledger Owner" });
  await visible(guestPayment.getByText(/\$10$/));
  const ownerId = await local.from("trips").select("created_by").eq("id", tripId).single();
  const guestId = await local.from("profiles").select("id").eq("display_name", "Ledger Guest").single();
  assert.equal(ownerId.error, null);
  assert.equal(guestId.error, null);
  const fixture = await local.from("settlements").insert([
    { trip_id: tripId, created_by: auth.data.user.id, from_user: auth.data.user.id,
      to_user: ownerId.data.created_by, amount_cents: 400, confirmed_at: new Date().toISOString() },
    { trip_id: tripId, created_by: guestId.data.id, from_user: guestId.data.id,
      to_user: ownerId.data.created_by, amount_cents: 200, confirmed_at: null },
  ]);
  assert.equal(fixture.error, null);
  const membership = await former.from("trip_members").select("revision").eq("trip_id", tripId).eq("user_id", auth.data.user.id).single();
  assert.equal(membership.error, null);
  assert.equal((await former.rpc("write_trip_membership", {
    p_trip_id: tripId, p_actor_id: auth.data.user.id, p_request_id: crypto.randomUUID(), p_revision: membership.data.revision,
  })).error, null);

  const formerRow = guest.getByRole("region", { name: "Where everyone stands" }).getByRole("listitem").filter({ hasText: "Departing Traveler" });
  await visible(formerRow.getByText("Left trip"));
  await visible(formerRow.getByText(/Owes .*\$6$/));
  await visible(guestPayment.getByText(/\$8$/));
  await visible(guest.getByRole("region", { name: "Payment history" }).getByText(/Ledger Guest to Ledger Owner.*\$2.*Pending/));
  await visible(owner.getByRole("region", { name: "Your balance" }).getByText(/\$16$/));
  assert.equal(await guest.getByRole("button", { name: "Confirm receipt" }).count(), 0);

  await record(owner, "Gas", "401");
  await visible(guestPayment.getByText(/\$10$/));
  await visible(formerRow.getByText(/Owes .*\$6$/));
  console.log("PASS empty ledger, live expenses, confirmed and pending transfers, former-member balance, read-only suggestions, and odd-cent totals in two browser sessions");
} finally {
  await browser.close();
}
