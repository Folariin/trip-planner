import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(api, "http://127.0.0.1:54321");
const base = "http://127.0.0.1:3210";
const mobile = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
const exact = { exact: true };
const nav = (page) => page.getByRole("navigation", { name: "Trip sections" });
const activity = (page) => nav(page).getByRole("link", { name: "Activity", exact: true });
const list = (page) => page.getByRole("list", { name: "Recorded activity" });
const live = (page) => page.getByText("Live updates connected", exact);
const visible = (element) => element.waitFor({ state: "visible", timeout: 15_000 });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const browser = await chromium.launch({ channel: "chrome" });

try {
  const first = await browser.newContext({ ...mobile, permissions: ["clipboard-read", "clipboard-write"] });
  const second = await browser.newContext(mobile);
  for (const session of [first, second]) await session.addInitScript(() => {
    const repeat = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
  });
  const owner = await first.newPage(), guest = await second.newPage();
  await owner.goto(base + "/trips/new");
  await owner.locator("#trip-name").fill("Mobile event history");
  await owner.locator("#trip-currency").selectOption("CAD");
  await button(owner, "Create trip").click();
  await owner.getByLabel("Your name", exact).fill("Feed Organizer");
  const creating = owner.waitForRequest((request) => request.url().endsWith("/rest/v1/rpc/create_trip") && request.method() === "POST");
  await button(owner, "Save").click();
  const request = await creating;
  const actor = request.postDataJSON().p_expected_creator;
  const trip = request.postDataJSON().p_trip_id;
  const jwt = (await request.allHeaders()).authorization.split(" ")[1];
  assert.ok(actor && trip && jwt);
  const writer = createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { accessToken: async () => jwt });
  await owner.waitForURL("**/people");
  await button(owner, "Copy invite link").click();
  const invite = await owner.evaluate(() => navigator.clipboard.readText());

  await activity(owner).click();
  await visible(list(owner).getByText("Created the trip", exact));
  assert.equal(await activity(owner).getAttribute("aria-current"), "page");
  assert.ok(await list(owner).locator("time").first().getAttribute("title").then((title) => title.includes("UTC")));

  await guest.goto(invite);
  await guest.getByLabel("Your name", exact).fill("Feed Guest");
  await button(guest, "Join the trip").click();
  await guest.waitForURL("**/plan");
  await activity(guest).click();
  await visible(live(guest));
  await visible(live(owner));
  await visible(list(owner).getByText("Feed Guest", exact));

  const item = async (title) => {
    const mutation = { p_trip_id: trip, p_actor_id: actor, p_request_id: randomUUID(),
      p_item: { title, type: "activity", status: "planned" } };
    const result = await writer.rpc("write_itinerary_item", mutation);
    assert.equal(result.error, null);
    return { mutation, id: result.data };
  };
  const removed = await item("Archived boat trip");
  assert.equal((await writer.rpc("write_itinerary_item", removed.mutation)).data, removed.id);
  assert.equal((await writer.rpc("write_itinerary_item", {
    ...removed.mutation, p_request_id: randomUUID(), p_item_id: removed.id, p_revision: 1, p_item: null,
  })).error, null);
  await visible(list(guest).getByText("Deleted an itinerary item", exact));
  assert.equal(await list(guest).getByText("Archived boat trip", exact).count(), 2);

  for (let index = 1; index <= 24; index++) await item("History item " + index);
  await visible(list(guest).getByText("History item 24", exact));
  await guest.getByRole("link", { name: "Older activity", exact: true }).click();
  const history = list(guest);
  await visible(history.getByText("Archived boat trip", exact).first());
  assert.equal(await history.getByText("History item 24", exact).count(), 0);
  const before = await history.locator("p").allTextContents();

  await item("Live arrival during pagination");
  await visible(guest.getByRole("complementary", { name: "Latest activity" }).getByText("Live arrival during pagination", exact));
  assert.deepEqual(await history.locator("p").allTextContents(), before);
  await guest.getByRole("link", { name: "Back to newest activity", exact: true }).click();
  await visible(list(guest).getByText("Live arrival during pagination", exact));
  assert.equal(await list(guest).getByText("Live arrival during pagination", exact).count(), 1);
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  await guest.goto(`${base}/trips/${trip}/activity?at=2000-01-01T01%3A00%3A00Z&before=1`);
  await visible(guest.getByText("No activity to show", exact));
  console.log("PASS mobile discovery, historical deletion, exact retry, stable pagination with a live head, timestamps and empty history");
} finally {
  await browser.close();
}
