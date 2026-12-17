const { createClient } = require("@supabase/supabase-js");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:3210";
const exact = { exact: true };
const button = (page, name) => page.getByRole("button", { name, exact: true });
const tab = (page, name) => page.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name, exact: true });
const text = (page, label) => page.getByText(label, exact).first();
const visible = (element) => element.waitFor({ state: "visible", timeout: 10000 });
async function amount(page, digits) {
  for (const digit of digits) await button(page.getByRole("group", { name: "Amount keypad" }), digit).click();
}
function trace(page) {
  const actions = [];
  page.on("websocket", (socket) => {
    if (!socket.url().includes("/realtime/v1/")) return;
    socket.on("framereceived", ({ payload }) => {
      try {
        const frame = JSON.parse(payload);
        const type = Array.isArray(frame) ? frame[3] : frame.event;
        const body = Array.isArray(frame) ? frame[4] : frame.payload;
        if (type === "postgres_changes") actions.push(body.data.record.action);
      } catch { /* Heartbeats carry no record. */ }
    });
  });
  return actions;
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const first = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const second = await browser.newContext();
    for (const context of [first, second]) await context.addInitScript(() => {
      const original = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : original(callback, delay, ...args);
    });
    const owner = await first.newPage();
    const member = await second.newPage();
    owner.setDefaultTimeout(10000);
    member.setDefaultTimeout(10000);
    const events = trace(member);
    await owner.goto(base + "/trips/new");
    await owner.locator("#trip-name").fill("PR I Browser " + Date.now());
    await owner.locator("#trip-currency").selectOption("CAD");
    await button(owner, "Create trip").click();
    await owner.getByLabel("Your name", exact).fill("Cost Organizer");
    await button(owner, "Save").click();
    await owner.waitForURL("**/people");
    await button(owner, "Copy invite link").click();
    const invite = await owner.evaluate(() => navigator.clipboard.readText());
    await member.goto(invite);
    await member.getByLabel("Your name", exact).fill("Cost Guest");
    await button(member, "Join the trip").click();
    await member.waitForURL("**/plan");
    await visible(text(member, "Live updates connected"));
    await tab(owner, "Plan").click();
    await button(owner, "Add item").click();
    const dialog = owner.getByRole("dialog");
    await dialog.getByLabel("Title", exact).fill("Train tickets");
    await dialog.locator("select[name=status]").selectOption("planned");
    await dialog.getByLabel(/Estimated cost/).fill("20.00");
    await button(owner, "Save item").click();
    await visible(text(member, "Train tickets"));
    await tab(member, "Money").click();
    await visible(text(member, "Estimated trip cost"));
    const article = owner.locator("article").filter({ hasText: "Train tickets" });
    await article.getByRole("link", { name: /record|cost/i }).click();
    assert.equal(await owner.getByRole("button", { name: "You, in the split" }).getAttribute("aria-pressed"), "true");
    assert.equal(await owner.getByRole("button", { name: "Cost Guest, in the split" }).getAttribute("aria-pressed"), "true");
    await owner.getByRole("group", { name: "Paid by" }).getByRole("button", { name: "Cost Guest" }).click();
    await amount(owner, "1001");
    await button(owner, "Custom").click();
    await owner.getByLabel("Share for You", exact).fill("7.01");
    await owner.getByLabel("Share for Cost Guest", exact).fill("0");
    assert.ok(await button(owner, "Save · Cost Guest paid").isDisabled());
    await owner.getByLabel("Share for Cost Guest", exact).fill("3.00");
    assert.ok(await button(owner, "Save · Cost Guest paid").isEnabled());
    await button(owner, "Save · Cost Guest paid").click();
    await owner.waitForURL("**/money");
    await visible(text(member, "Train tickets"));
    assert.ok(events.includes("expense.created"));
    const edit = (page, title) => page.getByRole("link", { name: "Edit " + title, exact: true });
    await edit(owner, "Train tickets").click();
    await owner.locator("#cost-title").fill("Owner's unsaved correction");
    await edit(member, "Train tickets").click();
    await member.locator("#cost-title").fill("Guest correction");
    await button(member, "Save · You paid").click();
    await member.waitForURL("**/money");
    await visible(text(member, "Guest correction"));

    const latest = owner.getByRole("region", { name: "Latest expense" });
    await visible(latest.getByText(/This cost changed/));
    assert.equal(await owner.locator("#cost-title").inputValue(), "Owner's unsaved correction");
    assert.ok(await button(owner, "Save · Cost Guest paid").isDisabled());
    await latest.getByRole("button", { name: "Keep my draft against this version" }).click();
    await button(owner, "Save · Cost Guest paid").click();
    await owner.waitForURL("**/money");
    await visible(text(member, "Owner's unsaved correction"));
    assert.ok(events.includes("expense.updated"));
    await tab(member, "Overview").click();
    await visible(member.getByText(/Recorded spending.*10\.01/));
    console.log("PASS custom cents, blocked mismatch, realtime correction and explicit stale draft review");

    await edit(owner, "Owner's unsaved correction").click();
    await button(owner, "Delete cost").click();
    await visible(owner.getByText(/Deleting this cost changes members/));
    await owner.route("**/rest/v1/rpc/delete_expense", async (route) => {
      const response = await route.fetch();
      assert.ok(response.ok(), "Deletion committed before response was dropped");
      await route.abort("failed");
    }, { times: 1 });
    await button(owner, "Delete cost permanently").click();
    await visible(button(owner, "Retry this cost"));
    await visible(member.getByText("Group forecast", exact).locator("..").getByText(/20/));
    assert.ok(events.includes("expense.deleted"));
    await owner.getByRole("link", {name: "Check Money", exact: true}).click();
    const recovery = owner.getByRole("region", { name: "Unresolved expense" });
    await visible(recovery.getByText(/Delete.*Owner.s unsaved correction/));
    await recovery.getByRole("link", {name: "Open expense recovery", exact: true}).click();
    await visible(button(owner, "Retry this cost"));
    await owner.reload();
    await visible(button(owner, "Retry this cost"));
    await owner.route("**/rest/v1/rpc/delete_expense", (route) => route.fulfill({
      status: 404, json: { code: "PGRST202", message: "Function temporarily unavailable" },
    }), { times: 1 });
    await button(owner, "Retry this cost").click();
    await visible(text(owner, "Expense changes are temporarily unavailable. Please try again later."));
    await owner.reload();
    await visible(button(owner, "Retry this cost"));
    await button(owner, "Retry this cost").click();
    await owner.waitForURL("**/money");
    await visible(text(owner, "Costs (0)"));
    assert.equal(await recovery.count(), 0);
    await tab(member, "Plan").click();
    await visible(text(member, "Train tickets"));
    console.log("PASS confirmed deletion, lost-response retry after reload, restored forecast and preserved itinerary item");
    const third = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    assert.equal((await third.auth.signInAnonymously()).error, null);
    const joined = await third.rpc("join_trip", {
      p_invite_code: new URL(invite).pathname.split("/").at(-1), p_display_name: "Departing member",
    });
    assert.equal(joined.error, null);
    await member.reload();
    await member.locator("article").filter({ hasText: "Train tickets" }).getByRole("link", { name: /record|cost/i }).click();
    await visible(button(member, "Departing member, in the split"));
    await member.getByRole("group", { name: "Paid by" }).getByRole("button", { name: "Cost Organizer" }).click();
    await amount(member, "900");
    await button(member, "Save · Cost Organizer paid").click();
    await member.waitForURL("**/money");
    await edit(member, "Train tickets").click();
    await visible(text(member, "Only the current active payer or an organizer can change who paid."));
    assert.ok(await member.getByRole("group", { name: "Paid by" }).getByRole("button", { name: "You" }).isDisabled());
    await visible(button(member, "Delete cost"));
    assert.equal((await third.rpc("leave_trip", { p_trip_id: joined.data })).error, null);
    await visible(text(member, "Only an active organizer can delete a cost involving former members."));
    assert.equal(await button(member, "Delete cost").count(), 0);
    await visible(member.getByText(/Equal splitting is unavailable/));
    assert.ok(await button(member, "Equal").isDisabled());
    await button(member, "Review updated split").click();
    assert.equal(await member.getByLabel("Share for Departing member", exact).inputValue(), "3.00");
    assert.equal(await member.getByLabel("Share for Departing member", exact).getAttribute("readonly"), "");
    await owner.reload();
    await edit(owner, "Train tickets").click();
    await button(owner, "Delete cost").click();
    await visible(owner.getByText(/This also changes former members’ balances/));
    await button(owner, "Delete cost permanently").click();
    await owner.waitForURL("**/money");
    await visible(text(owner, "Costs (0)"));
    console.log("PASS recorder payer restriction, live departure, locked share explanation and organizer-only confirmed deletion");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
