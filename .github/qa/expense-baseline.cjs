const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
(async () => {
  const url = process.env.SUPABASE_TEST_URL;
  assert.equal(url, "http://127.0.0.1:54321");
  const client = createClient(url, process.env.SUPABASE_TEST_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const must = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
  const { user } = must(await client.auth.signInAnonymously());
  must(await client.from("profiles").insert({ id: user.id, display_name: "Baseline fixture" }));
  const trip = randomUUID();
  must(await client.rpc("create_trip", { p_trip_id: trip, p_name: "Local baseline", p_currency: "CAD" }));
  const result = await client.rpc("create_expense", {
    p_trip_id: trip, p_actor_id: user.id, p_request_id: randomUUID(), p_title: "New receipt RPC",
    p_amount_cents: 1, p_paid_by: user.id, p_member_ids: [user.id],
  });
  assert.equal(result.error?.code, "PGRST202");
  const legacy = must(await client.rpc("create_expense", {
    p_trip_id: trip, p_title: "Legacy fixture", p_amount_cents: 1, p_paid_by: user.id,
    p_shares: [{ user_id: user.id, share_cents: 1 }],
  }));
  assert.ok(legacy, "existing legacy RPC is still callable on baseline");
  console.log("PASS production baseline direct probe: receipt signature unavailable; legacy signature still callable on this local mirror");
})().catch(error => { console.error(error); process.exitCode = 1; });
