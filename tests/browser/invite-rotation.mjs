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
const unknown = "We couldn’t tell if that went through. Check the latest before trying again.";
const browser = await chromium.launch({ channel: "chrome" });

try {
  async function context() {
    const session = await browser.newContext(mobile);
    await session.addInitScript(() => {
      const repeat = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
      Object.defineProperty(navigator.clipboard, "writeText", { value: async () => { throw new Error("Clipboard unavailable"); } });
    });
    return session;
  }
  const owner = await (await context()).newPage();
  const member = await (await context()).newPage();
  const pendingJoin = await (await context()).newPage();
  const visitor = await (await context()).newPage();

  await owner.goto(base + "/trips/new");
  await owner.locator("#trip-name").fill("Invitation security trip");
  await owner.locator("#trip-currency").selectOption("CAD");
  await button(owner, "Create trip").click();
  await owner.getByLabel("Your name", exact).fill("Invite Organizer");
  await button(owner, "Save").click();
  await owner.waitForURL("**/people");
  await button(owner, "Copy invite link").click();
  const oldLink = await owner.getByLabel("Current invite link", exact).inputValue();

  await member.goto(oldLink);
  await member.getByLabel("Your name", exact).fill("Existing Member");
  await button(member, "Join the trip").click();
  await member.waitForURL("**/plan");
  await tab(member, "People").click();
  await visible(member.getByText("Live updates connected", exact));
  await button(member, "Copy invite link").click();
  const visibleLink = member.getByLabel("Current invite link", exact);
  assert.equal(await visibleLink.inputValue(), oldLink);
  assert.equal(await button(member, "Reset invite link").count(), 0);

  await pendingJoin.goto(oldLink);
  await pendingJoin.getByLabel("Your name", exact).fill("Recovered Join");
  let committed;
  const joined = new Promise((resolve) => { committed = resolve; });
  await pendingJoin.route("**/rest/v1/rpc/join_trip", async (route) => {
    assert.equal((await route.fetch()).status(), 200);
    await route.abort();
    committed();
  }, { times: 1 });
  await button(pendingJoin, "Join the trip").click();
  await joined;

  await button(owner, "Reset invite link").click();
  await visible(owner.getByRole("group", { name: "Confirm invite reset" }));
  assert.equal(await owner.getByLabel("Current invite link", exact).inputValue(), oldLink);
  await button(owner, "Cancel reset").click();
  await button(owner, "Reset invite link").click();
  let sent;
  await owner.route("**/rest/v1/rpc/rotate_trip_invite", async (route) => {
    sent = route.request().postDataJSON();
    assert.equal((await route.fetch()).status(), 200);
    await route.abort();
  }, { times: 1 });
  await button(owner, "Confirm reset").click();
  await visible(owner.getByText(unknown, exact));
  await member.waitForFunction((old) => document.querySelector('input[readonly]')?.value !== old, oldLink);
  const newLink = await visibleLink.inputValue();
  assert.notEqual(newLink, oldLink);
  assert.match(newLink, /\/join\/[0-9a-f]{32}$/);

  await owner.reload();
  const retry = owner.waitForRequest((request) => request.url().endsWith("/rpc/rotate_trip_invite"));
  await button(owner, "Retry invite reset").click();
  assert.deepEqual((await retry).postDataJSON(), sent);
  await visible(owner.getByLabel("Current invite link", exact));
  assert.equal(await owner.getByLabel("Current invite link", exact).inputValue(), newLink);
  await tab(owner, "Activity").click();
  const feed = owner.getByRole("list", { name: "Recorded activity" });
  await visible(feed.getByText("Reset the invite link", exact));
  assert.equal(await feed.getByText("Reset the invite link", exact).count(), 1);
  assert.ok(!(await feed.innerText()).includes(newLink.split("/").at(-1)));

  await visitor.goto(oldLink);
  await visible(visitor.getByRole("heading", { name: "This invitation is unavailable" }));
  assert.equal(await button(visitor, "Join the trip").count(), 0);
  await pendingJoin.goto(oldLink);
  await button(pendingJoin, "Check earlier join").click();
  await pendingJoin.waitForURL("**/people");
  await visible(pendingJoin.getByRole("heading", { name: /^In this trip/ }));

  await visitor.goto(newLink);
  await visitor.getByLabel("Your name", exact).fill("Replacement Link Guest");
  await button(visitor, "Join the trip").click();
  await visitor.waitForURL("**/plan");
  await visible(member.getByText("Replacement Link Guest", { exact: true }));
  console.log("PASS mobile rotation confirmation, realtime sharing, lost reset recovery, expired join recovery and new-code join");
} finally {
  await browser.close();
}
