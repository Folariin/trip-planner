import { afterEach, expect, it, vi } from "vitest";
import { setParticipation } from "./index";

const { rpc, response } = vi.hoisted(() => ({
  rpc: vi.fn(),
  response: vi.fn(),
}));

vi.mock("../supabase/client", () => ({ createClient: () => ({ rpc }) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("binds the rendered actor to the request and tells switched sessions to reload", async () => {
  vi.stubEnv("NEXT_PUBLIC_DATA_SOURCE", "supabase");
  rpc.mockReturnValue({ abortSignal: response });
  response.mockResolvedValue({ data: null, error: { code: "PT409" }, status: 409 });

  await expect(setParticipation("item", "member", false, "viewer")).resolves.toMatchObject({
    ok: false, error: { code: "conflict" },
  });
  expect(rpc).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledWith("set_item_participation", {
    p_item_id: "item", p_user_id: "member", p_expected_user: "viewer", p_taking_part: false,
  });
});

it("leaves a lost response unresolved without replaying the write", async () => {
  vi.stubEnv("NEXT_PUBLIC_DATA_SOURCE", "supabase");
  rpc.mockReturnValue({ abortSignal: response });
  response.mockResolvedValue({ data: null, error: { code: "" }, status: 0 });

  await expect(setParticipation("item", "viewer", false, "viewer")).rejects.toThrow("outcome is unknown");
  expect(rpc).toHaveBeenCalledOnce();
});

it.each([
  { code: "PT404", status: 404, expected: "not_found" },
  { code: "22023", status: 400, expected: "invalid" },
  { code: "22P02", status: 400, expected: "invalid" },
])("maps $code to a known $expected refusal without replay", async ({ code, status, expected }) => {
  vi.stubEnv("NEXT_PUBLIC_DATA_SOURCE", "supabase");
  rpc.mockReturnValue({ abortSignal: response });
  response.mockResolvedValue({ data: null, error: { code }, status });
  await expect(setParticipation("item", "viewer", false, "viewer")).resolves.toMatchObject({
    ok: false, error: { code: expected },
  });
  expect(rpc).toHaveBeenCalledOnce();
});
