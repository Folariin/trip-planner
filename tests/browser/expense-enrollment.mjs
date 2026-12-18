import assert from "node:assert/strict";
import { createRequire } from "node:module";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:54321");
const base = "http://127.0.0.1:3210";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const visible = (element) => element.waitFor({ state: "visible", timeout: 15_000 });
const browser = await chromium.launch({ channel: "chrome" });

try {
  const mobile = { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true };
  const payerSession = await browser.newContext({ ...mobile, permissions: ["clipboard-read", "clipboard-write"] });
  const guestSession = await browser.newContext(mobile);
  for (const session of [payerSession, guestSession]) await session.addInitScript(() => {
    const repeat = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => delay === 30000 ? 0 : repeat(callback, delay, ...args);
  });
  const payer = await payerSession.newPage(), guest = await guestSession.newPage();
  await payer.goto(base + "/trips/new");
  await payer.locator("#trip-name").fill("Mobile split review");
  await payer.locator("#trip-currency").selectOption("CAD");
  await button(payer, "Create trip").click();
  await payer.getByLabel("Your name", { exact: true }).fill("Split Payer");
  await button(payer, "Save").click();
  await payer.waitForURL("**/people");
  await button(payer, "Copy invite link").click();
  const invite = await payer.evaluate(() => navigator.clipboard.readText());
  await payer.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name: "Money", exact: true }).click();
  await link(payer, "Add a cost").click();
  await payer.getByLabel("What was it for?").fill("Alpine lodge");
  for (const digit of "1001") await button(payer.getByRole("group", { name: "Amount keypad" }), digit).click();
  await button(payer, "Save · You paid").click();
  await payer.waitForURL("**/money");
  await visible(payer.getByText("Live updates connected", { exact: true }));

  await guest.goto(invite);
  await guest.getByLabel("Your name", { exact: true }).fill("Late Guest");
  await button(guest, "Join the trip").click();
  await guest.waitForURL("**/catch-up?joined=1");
  await guest.getByLabel("Select Alpine lodge", { exact: true }).check();
  await visible(guest.getByText(/Additional recorded shares if confirmed:.*\$5/));
  await visible(guest.getByText(/Split Payer.*Recorded:.*\$10\.01.*Hypothetical:.*\$5\.01/));
  await visible(guest.getByText(/Late Guest.*Recorded: No share.*Hypothetical:.*\$5/));
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  await guest.route("**/rest/v1/rpc/write_expense_enrollment", async (route) => {
    const response = await route.fetch();
    assert.ok(response.ok(), "Enrollment committed before the reply was lost");
    await route.abort();
  }, { times: 1 });
  await button(guest, "Confirm selected expenses").click();
  await visible(guest.getByText("Unresolved expense share request"));
  await guest.reload();
  await button(guest, "Retry share request").click();
  await guest.getByText("Unresolved expense share request").waitFor({ state: "hidden" });
  await visible(guest.getByText(/Your recorded share:.*\$5/));
  const notices = payer.getByRole("region", { name: "Expense share notices" });
  await visible(notices.getByText("Late Guest joined Alpine lodge."));
  await visible(notices.getByText(/Your share:.*\$10\.01.*\$5\.01/));
  assert.equal(await notices.getByText("Late Guest joined Alpine lodge.").count(), 1);

  await link(notices, "Review undo").click();
  await visible(payer.getByText("Remove Late Guest and redistribute their share among the remaining participants."));
  await visible(payer.getByText(/Split Payer.*Recorded:.*\$5\.01.*Hypothetical:.*\$10\.01/));
  payer.once("dialog", (dialog) => dialog.accept());
  await button(payer, "Confirm removal").click();
  await visible(payer.getByText("Removal is no longer available for this split. Review the current expense in Money."));
  await visible(guest.getByLabel("Select Alpine lodge", { exact: true }));
  await link(payer, "Back to Money").click();
  await visible(notices.getByText("Late Guest was removed from Alpine lodge."));
  assert.equal(await link(notices, "Review undo").count(), 0);
  console.log("PASS mobile join preview, exact reload recovery, Realtime payer notice and explicit undo across two sessions");
} finally {
  await browser.close();
}
