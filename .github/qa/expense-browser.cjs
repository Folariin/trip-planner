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
    const before = events.length;
    await button(owner, "Save · Cost Guest paid").click();
    await owner.waitForURL("**/money");
    await visible(text(member, "Train tickets"));
    await visible(text(member, "Recorded by Cost Organizer"));
    assert.ok(events.slice(before).includes("expense.created"), "remote Money updated via WebSocket");
    const estimate = member.getByText("Estimated trip cost", exact).locator("..");
    assert.match(await estimate.innerText(), /10\.01/);
    await tab(owner, "Plan").click();
    await visible(owner.getByText("your recorded share", exact).first());
    await visible(owner.getByRole("list", { name: "Recorded costs" }).getByText(/10\.01/));
    await visible(owner.getByRole("list", { name: "Recorded costs" }).getByText("Recorded by Cost Organizer"));
    await tab(owner, "Money").click();
    await owner.getByRole("link", { name: /add (a )?cost/i }).click();
    await owner.locator("#cost-title").fill("\u200b\u200d\u2060");
    await owner.getByRole("button", { name: "You, in the split" }).click();
    await amount(owner, "479");
    assert.ok(await button(owner, "Save · You paid").isDisabled());
    await visible(text(owner, "Enter a title with visible characters."));
    await owner.locator("#cost-title").fill("Parking");
    console.log("PASS recorder attribution and invisible-title rejection");
    let expenseWrites = 0;
    owner.on("request", request => {
      if (request.url().endsWith("/rest/v1/rpc/create_expense") && request.method() === "POST") expenseWrites++;
    });
    await owner.route("**/rest/v1/rpc/create_expense", async (route) => {
      const response = await route.fetch();
      assert.ok(response.ok(), "expense committed before abort");
      await route.abort("failed");
    }, { times: 1 });
    await button(owner, "Save · You paid").click();
    await visible(text(member, "Parking"));
    await visible(button(owner, "Retry this cost"));
    const storedRequest = () => owner.evaluate(() => Object.entries(sessionStorage)
      .find(([key]) => key.startsWith("expense-request:"))?.[1]);
    const originalRequest = await storedRequest();
    await owner.getByRole("link", { name: "Check Money", exact: true }).click();
    const recovery = owner.getByRole("region", { name: "Unresolved expense" });
    await visible(recovery.getByText(/Unresolved expense.*Parking/));
    assert.equal(await member.getByRole("region", { name: "Unresolved expense" }).count(), 0);
    assert.equal(expenseWrites, 1);
    assert.equal(await storedRequest(), originalRequest);
    await recovery.getByRole("link", { name: "Open expense recovery" }).click();
    await visible(button(owner, "Retry this cost"));
    assert.equal(expenseWrites, 1);
    assert.equal(await storedRequest(), originalRequest);
    await owner.reload();
    await visible(button(owner, "Retry this cost"));
    await button(owner, "Retry this cost").click();
    await owner.waitForURL("**/money");
    await visible(text(owner, "Parking"));
    assert.equal(await owner.getByText("Parking", exact).count(), 1);
    assert.equal(expenseWrites, 2);
    assert.equal(await recovery.count(), 0);
    console.log("PASS Money notice, profile isolation, unchanged request, explicit recovery and one recorded cost");
    await tab(owner, "Plan").click();
    await tab(member, "Plan").click();
    await button(owner, "I’m out").click();
    await visible(text(member, "Selected participants"));
    await button(member, "I’m out").click();
    await visible(text(owner, "Nobody participating"));
    await visible(owner.getByText("your recorded share", exact).first());
    await visible(owner.getByRole("list", { name: "Recorded costs" }).getByText(/10\.01/));
    await owner.locator("article").filter({ hasText: "Train tickets" }).getByRole("link", { name: /record|cost/i }).click();
    await visible(text(owner, "Choose who it’s for"));
    assert.equal(await owner.getByRole("button", { name: /left out/ }).count(), 2);
    await amount(owner, "100");
    assert.ok(await button(owner, "Save · You paid").isDisabled());
    console.log("PASS live linked and standalone costs, recorded budget replacement, lost response recovered after reload, participation independence and Nobody default");
    const tripPath = new URL(owner.url()).pathname.replace(/\/add-cost$/, "");
    const tripId = tripPath.split("/").pop();
    await owner.goto(base + tripPath + "/add-cost");
    await visible(text(owner, "Live updates connected"));
    await owner.locator("#cost-title").fill("Gas after membership changes");
    await amount(owner, "501");
    await owner.getByRole("group", { name: "Paid by" }).getByRole("button", { name: "Cost Guest" }).click();
    await visible(button(owner, "Save · Cost Guest paid"));
    assert.equal(await owner.getByRole("button", { name: "Cost Guest, in the split" }).getAttribute("aria-pressed"), "true");

    const cookie = (await second.cookies()).find(value => value.name.endsWith("-auth-token"));
    assert.ok(cookie, "Guest Auth cookie");
    const json = cookie.value.startsWith("base64-") ? Buffer.from(cookie.value.slice(7), "base64url").toString() : cookie.value;
    const token = JSON.parse(json).access_token;
    const leave = await second.request.post("http://127.0.0.1:54321/rest/v1/rpc/leave_trip", {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, Authorization: "Bearer " + token },
      data: { p_trip_id: tripId },
    });
    assert.ok(leave.ok(), "Guest left the local trip");
    const review = owner.getByRole("region", { name: "Review the expense split" });
    await visible(review.getByText(/Trip membership changed/));
    assert.ok(await button(owner, /Save/).isDisabled());
    assert.equal(await owner.locator("#cost-title").inputValue(), "Gas after membership changes");
    await review.getByRole("button", { name: "Review updated split" }).click();
    await visible(button(owner, "Choose a payer"));
    assert.ok(await button(owner, "Choose a payer").isDisabled());
    assert.equal(await owner.getByRole("button", { name: "You, in the split" }).getAttribute("aria-pressed"), "true");
    await owner.getByRole("group", { name: "Paid by" }).getByRole("button", { name: "You" }).click();
    assert.ok(await button(owner, "Save · You paid").isEnabled());
    await button(owner, "Save · You paid").click();
    await owner.waitForURL("**/money");
    await visible(text(owner, "Gas after membership changes"));
    console.log("PASS in-form Realtime departure blocks save until explicit review and payer selection");

  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
