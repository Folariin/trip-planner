import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));
const browser = await require("playwright")[engine].launch(
  process.env.HOSTED_SMOKE === "true" ? { channel: "chrome" } : {},
);
const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (process.env.HOSTED_SMOKE === "true") {
  assert.match(process.env.SMOKE_DEV_REF ?? "", /^[a-z]{20}$/);
  assert.equal(api, `https://${process.env.SMOKE_DEV_REF}.supabase.co`);
  assert.notEqual(process.env.SMOKE_DEV_REF, process.env.NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF);
} else assert.equal(api, "http://127.0.0.1:54321");

const base = "http://127.0.0.1:3210";
const data = ({ error, data }) => { assert.ifError(error); return data; };
const show = (element) => element.waitFor({ timeout: 25_000 });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const endpoint = (page, rpc) => page.waitForRequest((request) => request.url().endsWith("/rpc/" + rpc));
const newClient = () => createClient(api, key, { auth: { persistSession: false } });
function readCalls() {
  if (!process.env.BETA_DB_CONTAINER) return null;
  const query = "select coalesce(sum(calls),0) from pg_stat_statements where userid=(select oid from pg_roles where rolname='authenticated')";
  return Number(execFileSync("docker", ["exec", process.env.BETA_DB_CONTAINER, "psql", "-U", "postgres", "-Atc", query], { encoding: "utf8" }));
}
async function actor(page, request, id) {
  const jwt = (await request.allHeaders()).authorization.split(" ")[1];
  return { page, id, db: createClient(api, key, { accessToken: async () => jwt }) };
}
const mutation = (user, trip) => ({ p_trip_id: trip, p_actor_id: user.id, p_request_id: randomUUID() });
const contexts = await Promise.all([320, 375, 390].map((width) => browser.newContext({
  viewport: { width, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: "reduce",
})));

try {
  const [a, b, c] = await Promise.all(contexts.map((context) => context.newPage()));
  const newTripPage = await a.goto(base + "/trips/new");
  assert.equal(newTripPage?.headers()["content-security-policy"], "frame-ancestors 'none'");
  assert.equal(newTripPage?.headers()["x-frame-options"], "DENY");
  assert.equal(newTripPage?.headers()["x-content-type-options"], "nosniff");
  await a.locator("#trip-name").fill(process.env.HOSTED_SMOKE === "true" ? "Synthetic beta rehearsal " + process.env.GITHUB_RUN_ID : "Beta rehearsal");
  await a.locator("#trip-currency").selectOption("CAD");
  await button(a, "Create trip").click();
  await a.getByLabel("Your name", { exact: true }).fill("Ada Organizer");
  const creating = endpoint(a, "create_trip");
  await button(a, "Save").click();
  const creation = await creating;
  const { p_expected_creator, p_trip_id: trip } = creation.postDataJSON();
  const host = await actor(a, creation, p_expected_creator);
  const url = (path) => base + "/trips/" + trip + "/" + path;
  await a.waitForURL("**/people");
  const code = data(await host.db.rpc("get_trip_invite_code", { p_trip_id: trip }));
  const invite = base + "/join/" + code;
  async function join(page, name) {
    const invitePage = await page.goto(invite);
    assert.equal(invitePage?.headers()["referrer-policy"], "no-referrer");
    await page.getByLabel("Your name", { exact: true }).fill(name);
    const joining = endpoint(page, "join_trip");
    await button(page, "Join the trip").click();
    const request = await joining;
    await page.waitForURL(/\/(plan|catch-up)(\?|$)/);
    return actor(page, request, request.postDataJSON().p_expected_user);
  }
  const guest = await join(b, "Ben Traveler With A Long Display Name");
  await button(a, "Edit trip").click();
  const revisedName = "Beta rehearsal revised" + (process.env.HOSTED_SMOKE === "true" ? " " + process.env.GITHUB_RUN_ID : "");
  await a.getByLabel("Trip name", { exact: true }).fill(revisedName);
  await button(a, "Save trip details").click();
  await show(b.getByRole("heading", { name: revisedName }));

  const item = data(await host.db.rpc("write_itinerary_item", {
    ...mutation(host, trip), p_expected_currency: "CAD",
    p_item: { title: "Rail tickets", type: "transport", day: "2027-04-03", estimatedCents: 2501, status: "booked" },
  }));
  data(await guest.db.rpc("set_item_participation", { p_item_id: item, p_expected_user: guest.id, p_user_id: guest.id, p_taking_part: false }));
  const create = (title, amount, extra) => host.db.rpc("create_expense", {
    ...mutation(host, trip), p_expected_currency: "CAD", p_title: title, p_amount_cents: amount,
    p_paid_by: host.id, p_member_ids: [host.id, guest.id], p_item_id: item, ...extra,
  }).then(data);
  const equal = await create("Rail deposit", 1001, {});
  const custom = [{ user_id: host.id, share_cents: 99 }, { user_id: guest.id, share_cents: 202 }];
  const uneven = await create("Rail fees", 301, { p_custom_shares: custom });
  data(await host.db.rpc("update_expense", {
    ...mutation(host, trip), p_expense_id: uneven, p_revision: 1, p_title: "Rail fees corrected",
    p_amount_cents: 301, p_paid_by: host.id, p_member_ids: [host.id, guest.id], p_custom_shares: custom,
  }));
  const late = await join(c, "Cleo Late Arrival");
  await c.waitForURL("**/catch-up?joined=1");
  await show(c.getByText("Rail deposit", { exact: true }).first());
  const ordered = data(await host.db.from("expense_shares").select("user_id,share_cents").eq("expense_id", equal))
    .sort((x, y) => y.share_cents - x.share_cents || x.user_id.localeCompare(y.user_id));
  const enrollment = {
    ...mutation(late, trip), p_changes: [{ expenseId: equal, revision: 1,
      shares: { [ordered[0].user_id]: 334, [ordered[1].user_id]: 334, [late.id]: 333 } }],
  };
  assert.equal(data(await late.db.rpc("write_expense_enrollment", enrollment)), 1);
  assert.equal(data(await late.db.rpc("write_expense_enrollment", enrollment)), 1);

  const payment = (cents) => late.db.rpc("write_settlement", {
    ...mutation(late, trip), p_operation: "record", p_to_user: host.id, p_amount_cents: cents,
  }).then(data);
  const confirmed = await payment(100);
  assert.equal((await late.db.rpc("write_settlement", {
    ...mutation(late, trip), p_operation: "confirm", p_settlement_id: confirmed,
  })).error?.code, "42501");
  data(await host.db.rpc("write_settlement", { ...mutation(host, trip), p_operation: "confirm", p_settlement_id: confirmed }));
  const cancelled = await payment(25);
  data(await late.db.rpc("write_settlement", { ...mutation(late, trip), p_operation: "cancel", p_settlement_id: cancelled }));
  const roster = async (who) => data(await host.db.from("trip_members").select("revision,role,status").eq("trip_id", trip).eq("user_id", who.id).single());
  data(await host.db.rpc("write_trip_membership", {
    ...mutation(host, trip), p_revision: (await roster(guest)).revision, p_target_user: guest.id, p_role: "organizer",
  }));
  await c.goto(url("plan"));
  await show(c.getByText("Live updates connected", { exact: true }));
  const laterItem = "Synthetic post-departure itinerary";
  data(await late.db.rpc("write_trip_membership", { ...mutation(late, trip), p_revision: (await roster(late)).revision }));
  data(await guest.db.rpc("write_itinerary_item", {
    ...mutation(guest, trip), p_item: { title: laterItem, type: "activity", status: "planned" },
  }));
  await c.waitForURL("**/former");
  const summaryBefore = readCalls();
  const summaryStart = performance.now();
  await c.reload();
  await show(c.getByRole("heading", { name: /You owe/ }));
  console.log("PERFORMANCE " + JSON.stringify({ route: "former", elapsedMs: Math.round(performance.now() - summaryStart),
    authenticatedStatementDelta: summaryBefore === null ? null : readCalls() - summaryBefore }));
  assert.equal(await c.getByText(laterItem, { exact: true }).count(), 0);
  assert.equal(c.url(), url("former"));
  assert.deepEqual(data(await late.db.from("items").select("id").eq("trip_id", trip)), []);
  assert.deepEqual(data(await late.db.from("activity").select("id").eq("trip_id", trip)), []);
  const former = data(await late.db.rpc("get_former_trip", { p_trip_id: trip }));
  assert.equal(former.netCents, -233);
  await c.goto(invite);
  await button(c, "Rejoin the trip").click();
  await c.waitForURL("**/catch-up?joined=1");
  const current = data(await guest.db.rpc("get_trip_invite", { p_trip_id: trip }).single());
  data(await guest.db.rpc("rotate_trip_invite", { ...mutation(guest, trip), p_revision: current.revision }));
  assert.deepEqual(data(await newClient().rpc("get_trip_preview", { p_invite_code: code })), []);
  const rotated = data(await guest.db.rpc("get_trip_invite_code", { p_trip_id: trip }));
  assert.notEqual(code, rotated);
  assert.equal(data(await newClient().rpc("get_trip_preview", { p_invite_code: rotated }))[0].name, revisedName);
  assert.equal((await roster(guest)).role, "organizer");

  const balances = new Map([host, guest, late].map(({ id }) => [id, 0]));
  const add = (id, cents) => balances.set(id, balances.get(id) + cents);
  const costs = data(await host.db.from("expenses").select("id,paid_by,amount_cents,expense_shares(user_id,share_cents)").eq("trip_id", trip));
  for (const cost of costs) {
    assert.equal(cost.expense_shares.reduce((sum, s) => sum + s.share_cents, 0), cost.amount_cents);
    add(cost.paid_by, cost.amount_cents);
    for (const share of cost.expense_shares) add(share.user_id, -share.share_cents);
  }
  for (const payment of data(await host.db.from("settlements").select("*").eq("trip_id", trip))) {
    if (payment.confirmed_at) { add(payment.from_user, payment.amount_cents); add(payment.to_user, -payment.amount_cents); }
  }
  assert.deepEqual([...balances.values()], [769, -536, -233]);
  assert.equal([...balances.values()].reduce((sum, value) => sum + value, 0), 0);
  await c.getByRole("link", { name: "Continue to Plan", exact: true }).click();
  await c.waitForURL(url("plan"));
  for (const [participant, amount] of [[host, "7.69"], [guest, "5.36"], [late, "2.33"]]) {
    await participant.page.getByRole("navigation", { name: "Trip sections" })
      .getByRole("link", { name: "Money", exact: true }).click();
    await participant.page.waitForURL(url("money"));
    const summary = participant.page.getByRole("region", { name: "Your balance" });
    await show(summary.getByText(new RegExp(amount.replace(".", "\\."))).first());
    await show(participant.page.getByText("Record payments you already made outside the app. No money moves here."));
  }

  // Use the actual trip navigation on the existing Money page while reconciliation
  // is in flight. Hold the membership check that precedes a route refresh.
  await a.bringToFront();
  await show(a.getByText("Live updates connected", { exact: true }));
  const membershipCheck = (request) => {
    const target = new URL(request.url());
    return request.method() === "GET" && target.pathname === "/rest/v1/trip_members"
      && target.searchParams.get("select") === "status"
      && target.searchParams.get("trip_id") === "eq." + trip
      && target.searchParams.get("user_id") === "eq." + host.id;
  };
  let releaseRefresh;
  const refreshPending = new Promise((resolve) => { releaseRefresh = resolve; });
  await a.route("**/rest/v1/trip_members?*", async (route) => {
    if (membershipCheck(route.request())) await refreshPending;
    await route.continue();
  });
  try {
    const requested = a.waitForRequest(membershipCheck);
    await a.evaluate(() => window.dispatchEvent(new Event("focus")));
    await requested;
    const activityLink = a.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name: "Activity", exact: true });
    await activityLink.click();
    await a.waitForURL(url("activity"));
    const checked = a.waitForResponse((response) => membershipCheck(response.request()));
    releaseRefresh();
    assert.ok((await checked).ok(), "The in-flight membership check should complete after navigating");
  } finally {
    releaseRefresh();
    await a.unrouteAll({ behavior: "wait" });
  }
  await a.waitForURL(url("activity"));
  await show(a.getByRole("list", { name: "Recorded activity" }));

  // Recover missed events on a fresh page with the original organizer's session.
  const reconnect = await contexts[0].newPage();
  try {
    await reconnect.goto(url("activity"));
    await show(reconnect.getByText("Live updates connected", { exact: true }));
    await contexts[0].setOffline(true);
    try {
      data(await guest.db.rpc("write_itinerary_item", {
        ...mutation(guest, trip), p_item: { title: "Offline reconciliation stop", type: "activity", status: "planned" },
      }));
    } finally {
      await contexts[0].setOffline(false);
    }
    await show(reconnect.getByText("Offline reconciliation stop", { exact: true }));
  } finally {
    await reconnect.close();
  }

  if (engine === "chromium" && process.env.HOSTED_SMOKE !== "true") {
    const observer = await contexts[0].newPage();
    try {
      let dropped = 0;
      let checks = 0;
      await observer.routeWebSocket(/\/realtime\/v1\/websocket\?/, (socket) => {
        const upstream = socket.connectToServer();
        upstream.onMessage((message) => {
          const frame = typeof message === "string" ? JSON.parse(message) : null;
          const event = Array.isArray(frame) ? frame[3] : frame?.event;
          if (event === "postgres_changes") dropped += 1;
          else socket.send(message);
        });
      });
      observer.on("request", (request) => {
        const target = new URL(request.url());
        if (target.pathname === "/rest/v1/trip_members" && target.searchParams.get("select") === "status") checks += 1;
      });
      await observer.goto(url("activity"));
      await show(observer.getByText("Live updates connected", { exact: true }));
      await observer.waitForLoadState("networkidle");
      const start = performance.now();
      for (const title of ["Missed activity one", "Missed activity two", "Missed activity three"]) {
        data(await guest.db.rpc("write_itinerary_item", { ...mutation(guest, trip), p_item: { title, type: "activity", status: "planned" } }));
      }
      await observer.getByText("Missed activity three", { exact: true }).waitFor({ timeout: 40_000 });
      assert.ok(dropped >= 3, "The observer should miss all three invalidation events");
      assert.ok(checks >= 1 && checks <= 3, "Reconciliation should use a bounded number of membership checks");
      console.log("REALTIME " + JSON.stringify({ dropped, checks, recoveredMs: Math.round(performance.now() - start) }));
    } finally {
      await observer.close();
    }
  }

  const axe = require.resolve("axe-core/axe.min.js");
  const findings = new Map();
  async function audit(browserContext, path, width, routeLabel) {
    const page = await browserContext.newPage();
    try {
      await page.setViewportSize({ width, height: 800 });
      const before = readCalls();
      const start = performance.now();
      const response = await page.goto(path);
      assert.ok(response?.ok(), `Failed to load ${new URL(path).pathname}`);
      await page.locator("main").waitFor();
      const elapsedMs = Math.round(performance.now() - start);
      const after = readCalls();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      await page.addScriptTag({ path: axe });
      const violations = await page.evaluate(async () =>
        (await window.axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } }))
          .violations.map(({ id, nodes }) => ({ id, elements: nodes.length, targets: nodes.slice(0, 4).map(({ target }) => target) })));
      const route = routeLabel ?? new URL(path).pathname.replace(trip, ":trip").replace(/^\/join\/[^/]+$/, "/join/:code");
      if (violations.length || overflow > 1) findings.set(route + "@" + width, { violations, overflow });
      console.log(JSON.stringify({ engine, route, width, elapsedMs, authenticatedStatementDelta: before === null ? null : after - before, overflow }));
      if (path === url("overview") && width === 320) {
        await page.keyboard.press("Tab");
        const back = page.getByRole("link", { name: "Back to my trips" });
        await back.focus();
        const focus = await back.evaluate((element) => ({
          visible: element.matches(":focus-visible"),
          color: getComputedStyle(element).outlineColor,
          surface: getComputedStyle(element.closest("header")).backgroundColor,
        }));
        assert.equal(focus.visible, true, "Keyboard focus should reach the trip header back link");
        assert.notEqual(focus.color, focus.surface, "Header focus ring should be distinct from the header");
      }
    } finally {
      await page.close();
    }
  }
  if (process.env.HOSTED_SMOKE !== "true") {
    for (const width of [320, 375, 390, 430]) {
      for (const path of [base + "/", base + "/trips/new", url("overview"), url("plan"),
        url("money"), url("people"), url("activity"), url("add-cost"), url("add-cost?expense=" + uneven), url("catch-up")]) {
        await audit(contexts[0], path, width);
      }
      await audit(contexts[2], invite, width);
      const previewContext = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
      try {
        await audit(previewContext, base + "/join/" + rotated, width, "/join/:newCode");
      } finally {
        await previewContext.close();
      }
    }
    console.log("ACCESSIBILITY_AND_OVERFLOW " + JSON.stringify(Object.fromEntries(findings)));
    assert.equal(findings.size, 0, "See ACCESSIBILITY_AND_OVERFLOW for affected routes");
  }
  if (engine === "chromium" && process.env.HOSTED_SMOKE !== "true") {
    for (const [size, members, items, expenses] of [["small", 3, 8, 4], ["medium", 8, 32, 16], ["large", 15, 96, 48]]) {
      const fixture = randomUUID();
      data(await host.db.rpc("create_trip", {
        p_trip_id: fixture, p_name: "Performance fixture " + size, p_currency: "CAD", p_expected_creator: host.id,
      }));
      const fixtureCode = data(await host.db.rpc("get_trip_invite_code", { p_trip_id: fixture }));
      const ids = [host.id];
      for (let index = 1; index < members; index += 1) {
        const db = newClient();
        const { user } = data(await db.auth.signInAnonymously());
        data(await db.rpc("join_trip", {
          p_invite_code: fixtureCode, p_expected_user: user.id, p_request_id: randomUUID(), p_display_name: "Synthetic traveler " + index,
        }));
        ids.push(user.id);
      }
      for (let index = 0; index < items; index += 1) {
        const itemId = data(await host.db.rpc("write_itinerary_item", {
          ...mutation(host, fixture), p_expected_currency: "CAD",
          p_item: { title: "Synthetic activity " + index, type: "activity", estimatedCents: 2501, status: "planned" },
        }));
        if (index < expenses) data(await host.db.rpc("create_expense", {
          ...mutation(host, fixture), p_expected_currency: "CAD", p_title: "Synthetic cost " + index,
          p_amount_cents: 1001, p_paid_by: host.id, p_member_ids: ids, p_item_id: itemId,
        }));
      }
      const fixturePath = base + "/trips/" + fixture;
      const paths = { home: base + "/", overview: fixturePath + "/overview", plan: fixturePath + "/plan",
        money: fixturePath + "/money", activity: fixturePath + "/activity" };
      for (const [route, path] of Object.entries(paths)) {
        const before = readCalls();
        const start = performance.now();
        assert.ok((await a.goto(path))?.ok());
        await show(a.locator("h1"));
        console.log("PERFORMANCE " + JSON.stringify({ size, members, items, expenses, route,
          elapsedMs: Math.round(performance.now() - start), authenticatedStatementDelta: before === null ? null : readCalls() - before }));
      }
      const older = a.getByRole("link", { name: "Older activity" });
      if (size !== "small") {
        const before = readCalls();
        const start = performance.now();
        await older.click();
        await show(a.getByRole("link", { name: "Back to newest activity" }));
        console.log("PERFORMANCE " + JSON.stringify({ size, route: "activity-older", elapsedMs: Math.round(performance.now() - start),
          authenticatedStatementDelta: before === null ? null : readCalls() - before }));
      }
    }
  }
  console.log("PASS three independent profiles, full ledger journey, former privacy, rejoin, rotation and missed-event recovery");
} finally {
  await browser.close();
}
