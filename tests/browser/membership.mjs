import assert from "node:assert/strict";
import { createRequire } from "node:module";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:54321");
const base = "http://127.0.0.1:3210";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const tab = (page, name) => page.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name, exact: true });
const visible = (element) => element.waitFor({ state: "visible", timeout: 15_000 });
const chrome = await chromium.launch({ channel: "chrome" });

try {
  const mobile = { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true };
  const organizerSession = await chrome.newContext({ ...mobile, permissions: ["clipboard-read", "clipboard-write"] });
  const payerSession = await chrome.newContext(mobile);
  for (const session of [organizerSession, payerSession]) await session.addInitScript(() => {
    const repeat = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
  });
  const organizer = await organizerSession.newPage();
  const payer = await payerSession.newPage();
  await organizer.goto(base + "/trips/new");
  await organizer.locator("#trip-name").fill("Mobile handover");
  await organizer.locator("#trip-currency").selectOption("CAD");
  await button(organizer, "Create trip").click();
  await organizer.getByLabel("Your name", { exact: true }).fill("Trip Founder");
  await button(organizer, "Save").click();
  await organizer.waitForURL("**/people");
  await visible(organizer.getByText("You’re the only organizer. Promote another member before leaving."));
  await button(organizer, "Copy invite link").click();
  const invite = await organizer.evaluate(() => navigator.clipboard.readText());

  await payer.goto(invite);
  await payer.getByLabel("Your name", { exact: true }).fill("Trip Payer");
  await button(payer, "Join the trip").click();
  await payer.waitForURL("**/plan");
  await tab(payer, "Money").click();
  await payer.getByRole("link", { name: "Add a cost", exact: true }).click();
  await payer.getByLabel("What was it for?").fill("Train booking");
  for (const digit of "1001") await button(payer.getByRole("group", { name: "Amount keypad" }), digit).click();
  await button(payer, "Save · You paid").click();
  await payer.waitForURL("**/money");
  await visible(payer.getByText("Live updates connected", { exact: true }));

  await button(organizer, "Make Trip Payer an organizer").click();
  await visible(organizer.getByRole("region", { name: "Confirm organizer role" }));
  await button(organizer, "Confirm role change").click();
  const oldPlan = await organizer.context().newPage();
  await oldPlan.goto(organizer.url().replace("/people", "/plan"));
  await visible(oldPlan.getByText("Live updates connected", { exact: true }));
  await button(organizer, "Leave this trip").click();
  const confirm = organizer.getByRole("region", { name: "Confirm departure" });
  await visible(confirm.getByText(/You owe .*\$5\.01 after confirmed payments/));
  await visible(confirm.getByText("Recorded expense shares"));

  await organizer.route("**/rest/v1/rpc/write_trip_membership", async (route) => {
    const response = await route.fetch();
    assert.ok(response.ok(), "Departure committed before the response was dropped");
    await route.abort();
  }, { times: 1 });
  await button(organizer, "Confirm leaving").click();
  await visible(organizer.getByText("Unresolved trip departure"));
  await organizer.waitForURL("**/former");
  await oldPlan.waitForURL("**/former");
  assert.equal(await oldPlan.getByRole("navigation", { name: "Trip sections" }).count(), 0);
  await organizer.reload();
  await button(organizer, "Retry membership request").click();
  await organizer.getByText("Unresolved trip departure").waitFor({ state: "hidden" });
  await visible(organizer.getByText("You can still settle your recorded balance."));
  const notice = payer.getByRole("region", { name: "Expense share notices" });
  await visible(notice.getByText(/Trip Founder left the trip.*Train booking stays.*\$5\.01/));
  assert.equal(await notice.getByText(/Trip Founder left the trip/).count(), 1);

  await visible(organizer.getByRole("region", { name: "Your recorded balance" }).getByRole("heading", { name: /You owe .*\$5\.01/ }));
  await oldPlan.reload();
  await visible(oldPlan.getByRole("region", { name: "Your recorded balance" }));
  assert.equal(await oldPlan.getByRole("navigation", { name: "Trip sections" }).count(), 0);
  assert.equal(await organizer.getByRole("link", { name: "Add a cost", exact: true }).count(), 0);
  await visible(organizer.getByRole("button", { name: "Record payment to Trip Payer", exact: true }));

  await organizer.goto(invite);
  const staleRequest = "8b9c4f86-a6b2-439a-8974-3f57f0738771";
  await organizer.evaluate(({ code, requestId }) => {
    sessionStorage.setItem("trip-planner:join:" + code + ":request", JSON.stringify({ requestId, revision: 1 }));
  }, { code: new URL(invite).pathname.split("/").at(-1), requestId: staleRequest });
  const rejoining = organizer.waitForRequest((request) => request.url().endsWith("/rest/v1/rpc/join_trip") && request.method() === "POST");
  await button(organizer, "Rejoin the trip").click();
  assert.notEqual((await rejoining).postDataJSON().p_request_id, staleRequest);
  await organizer.waitForURL("**/catch-up?joined=1");
  await visible(organizer.getByText(/Your recorded share:.*\$5\.01/));
  await organizer.getByRole("link", { name: "Continue to Plan", exact: true }).click();
  await tab(organizer, "People").click();
  const rows = organizer.getByRole("region", { name: "In this trip (2)" });
  await visible(rows.getByRole("listitem").filter({ hasText: "Trip Founder" }));
  assert.equal(await rows.getByRole("listitem").filter({ hasText: "Trip Founder" }).getByText("Organizer", { exact: true }).count(), 0);
  assert.ok(await organizer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  console.log("PASS mobile handover, confirmed departure with debt, exact recovery, Realtime payer notice, former settlement access and ordinary rejoin");
} finally {
  await chrome.close();
}
