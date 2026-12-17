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

  const history = (page) => page.getByRole("region", { name: "Payment history" });
  const partial = async () => {
    await button(guest, "Record payment to Ledger Owner").click();
    await guest.getByLabel("Payment amount", { exact: true }).fill("2.00");
    assert.ok(await button(guest, "Record payment").isDisabled());
    await guest.getByLabel("I sent this payment outside the app").check();
    await button(guest, "Record payment").click();
  };
  await guest.route("**/rest/v1/rpc/write_settlement", async (route) => {
    const committed = await route.fetch();
    assert.ok(committed.ok(), "Payment committed before the response was dropped");
    await route.abort();
  }, { times: 1 });
  await partial();
  await visible(guest.getByText("Unresolved payment request"));
  await guest.reload();
  await button(guest, "Retry payment request").click();
  await visible(history(guest).getByText(/Ledger Guest to Ledger Owner.*\$2.*Pending/));
  await visible(history(owner).getByText(/Ledger Guest to Ledger Owner.*\$2.*Pending/));
  await visible(guestPayment.getByText(/\$8$/));
  await visible(guest.getByRole("region", { name: "Your balance" }).getByText(/\$10$/));
  assert.equal(await history(guest).getByRole("button", { name: "Confirm receipt" }).count(), 0);
  assert.equal(await history(owner).getByRole("listitem").filter({ hasText: /\$2.*Pending/ }).count(), 1);
  owner.once("dialog", (dialog) => dialog.accept());
  await button(owner, "Confirm receipt").click();
  await visible(history(guest).getByText(/Ledger Guest to Ledger Owner.*\$2.*Confirmed/));
  await visible(guest.getByRole("region", { name: "Your balance" }).getByText(/\$8$/));

  await partial();
  await visible(history(owner).getByText(/Ledger Guest to Ledger Owner.*\$2.*Pending/));
  guest.once("dialog", (dialog) => dialog.accept());
  await button(guest, "Cancel payment").click();
  await visible(history(owner).getByText(/Ledger Guest to Ledger Owner.*\$2.*Cancelled/));
  await visible(guestPayment.getByText(/\$8$/));
  await visible(guest.getByRole("region", { name: "Your balance" }).getByText(/\$8$/));
  console.log("PASS live recording and confirmation, exact recovery after reload, partial repayments, cancellation and immutable history across two sessions");
} finally {
  await browser.close();
}
