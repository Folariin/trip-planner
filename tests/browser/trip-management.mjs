import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:54321");

const base = "http://127.0.0.1:3210";
const mobile = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
const exact = { exact: true };
const visible = (element) => element.waitFor({ state: "visible", timeout: 15_000 });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const tab = (page, name) => page.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name, exact: true });
const browser = await chromium.launch({ channel: "chrome" });

try {
  const organizer = await browser.newContext({ ...mobile, permissions: ["clipboard-read", "clipboard-write"] });
  const member = await browser.newContext(mobile);
  for (const session of [organizer, member]) await session.addInitScript(() => {
    const repeat = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
  });

  const owner = await organizer.newPage(), guest = await member.newPage();
  await owner.goto(base + "/trips/new");
  await owner.locator("#trip-name").fill("Mobile trip editor");
  await owner.locator("#trip-currency").selectOption("CAD");
  await button(owner, "Create trip").click();
  await owner.getByLabel("Your name", exact).fill("Trip Organizer");
  await button(owner, "Save").click();
  await owner.waitForURL("**/people");
  await button(owner, "Copy invite link").click();
  await guest.goto(await owner.evaluate(() => navigator.clipboard.readText()));
  await guest.getByLabel("Your name", exact).fill("Trip Editor");
  await button(guest, "Join the trip").click();
  await guest.waitForURL("**/plan");
  await tab(guest, "People").click();
  await visible(guest.getByText("Live updates connected", exact));
  await visible(owner.getByText("Live updates connected", exact));

  await button(owner, "Edit trip").click();
  await owner.getByLabel("Trip name", exact).fill("Organizer draft");
  await button(guest, "Edit trip").click();
  await guest.getByLabel("Trip name", exact).fill("Guest update");
  await button(guest, "Save trip details").click();
  await visible(owner.getByText("Someone changed the trip. Review the current details before saving your draft.", exact));
  assert.equal(await owner.getByLabel("Trip name", exact).inputValue(), "Organizer draft");
  assert.equal(await button(owner, "Save trip details").isDisabled(), true);
  await button(owner, "Keep my draft against these details").click();
  await tab(guest, "Activity").click();
  const feed = guest.getByRole("list", { name: "Recorded activity" });
  await visible(feed.getByText("Edited trip details", exact));

  let sent;
  await owner.route("**/rest/v1/rpc/update_trip", async (route) => {
    sent = route.request().postDataJSON();
    assert.equal((await route.fetch()).status(), 200);
    await route.abort();
  }, { times: 1 });
  await button(owner, "Save trip details").click();
  await visible(owner.getByText("Unresolved edit to Organizer draft", exact));
  // Wait for the dropped response before reloading the storage-backed recovery flow.
  await visible(owner.getByText("We couldn’t tell if that went through. Check the latest before trying again.", exact));
  await owner.reload();
  const repeated = owner.waitForRequest((request) => request.url().endsWith("/rpc/update_trip"));
  await button(owner, "Retry trip edit").click();
  assert.deepEqual((await repeated).postDataJSON(), sent);
  await visible(button(owner, "Edit trip"));
  await feed.getByText("Edited trip details", exact).nth(1).waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(await feed.getByText("Edited trip details", exact).count(), 2);
  await visible(feed.getByText("Trip Organizer", exact).first());
  console.log("PASS mobile active-member edit, realtime stale draft, lost response, reload recovery and one event per edit");
} finally {
  await browser.close();
}
